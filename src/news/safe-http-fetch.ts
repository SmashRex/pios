import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { ConnectionOptions } from "node:tls";
import ipaddr from "ipaddr.js";
import {
  Agent,
  fetch as undiciFetch,
  type Headers as UndiciHeaders,
  type Response as UndiciResponse,
} from "undici";

export type ResolvedAddress = { address: string; family: 4 | 6 };
export type HostResolver = (hostname: string) => Promise<readonly ResolvedAddress[]>;
export type SafeFetchImplementation = typeof undiciFetch;
export type SafeFetchDependencies = {
  resolveHost?: HostResolver;
  fetcher?: SafeFetchImplementation;
};

export type SafeFetchOptions = {
  headers: Record<string, string>;
  acceptedContentTypes: readonly string[];
  requireContentType?: boolean;
  maxBytes: number;
  timeoutMs: number;
  connectionTimeoutMs?: number;
  maxRedirects?: number;
};

export type SafeFetchTextResponse = {
  status: number;
  headers: UndiciHeaders;
  body: string;
  finalUrl: string;
};

export class SafeFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafeFetchError";
  }
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "local",
  "internal",
  "test",
  "example",
  "invalid",
  "onion",
  "home.arpa",
]);
const LOCAL_HOST_SUFFIXES = [...LOCAL_HOSTNAMES].map((hostname) => `.${hostname}`);

function normalizeHostname(hostname: string): string {
  const unbracketed =
    hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  return unbracketed.toLowerCase().replace(/\.$/, "");
}

export function isPublicIpAddress(address: string): boolean {
  if (!isIP(address)) return false;
  try {
    let parsed = ipaddr.parse(address);
    if (parsed instanceof ipaddr.IPv6 && parsed.isIPv4MappedAddress()) {
      parsed = parsed.toIPv4Address();
    }
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

export function validateHttpUrl(rawUrl: string | URL): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeFetchError("invalid URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SafeFetchError("only HTTP and HTTPS URLs are allowed");
  }
  if (url.username || url.password) {
    throw new SafeFetchError("URLs with embedded credentials are not allowed");
  }

  const hostname = normalizeHostname(url.hostname);
  if (
    !hostname ||
    LOCAL_HOSTNAMES.has(hostname) ||
    LOCAL_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new SafeFetchError("local or reserved hostnames are not allowed");
  }

  const expectedPort = url.protocol === "https:" ? "443" : "80";
  if (url.port && url.port !== expectedPort) {
    throw new SafeFetchError("only standard HTTP and HTTPS ports are allowed");
  }

  if (isIP(hostname) && !isPublicIpAddress(hostname)) {
    throw new SafeFetchError("destination is not public");
  }

  url.hash = "";
  return url;
}

async function systemHostResolver(hostname: string): Promise<readonly ResolvedAddress[]> {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  return addresses.map(({ address, family }) => ({ address, family: family as 4 | 6 }));
}

function validateResolvedAddresses(
  addresses: readonly ResolvedAddress[]
): readonly ResolvedAddress[] {
  if (addresses.length === 0) {
    throw new SafeFetchError("destination could not be resolved");
  }

  for (const entry of addresses) {
    const family = isIP(entry.address);
    if (
      (family !== 4 && family !== 6) ||
      family !== entry.family ||
      !isPublicIpAddress(entry.address)
    ) {
      throw new SafeFetchError("destination resolves to a prohibited address");
    }
  }

  return addresses;
}

async function resolvePublicAddresses(
  hostname: string,
  resolver: HostResolver,
  signal: AbortSignal
): Promise<readonly ResolvedAddress[]> {
  const normalized = normalizeHostname(hostname);
  const literalFamily = isIP(normalized);
  if (literalFamily) {
    return validateResolvedAddresses([
      { address: normalized, family: literalFamily as 4 | 6 },
    ]);
  }

  try {
    const resolved = await waitForAbortable(
      Promise.resolve().then(() => resolver(normalized)),
      signal
    );
    return validateResolvedAddresses(resolved);
  } catch (error) {
    if (error instanceof SafeFetchError) throw error;
    if (signal.aborted) throw new SafeFetchError("request timed out");
    throw new SafeFetchError("destination resolution failed");
  }
}

export function createPinnedLookup(
  hostname: string,
  addresses: readonly ResolvedAddress[]
): NonNullable<ConnectionOptions["lookup"]> {
  const expectedHostname = normalizeHostname(hostname);

  return (requestedHostname, options, callback) => {
    const requested = normalizeHostname(requestedHostname);
    const family =
      options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : Number(options.family ?? 0);
    const matching = addresses.filter((entry) => !family || entry.family === family);

    if (requested !== expectedHostname || matching.length === 0) {
      const error = Object.assign(new Error("Pinned destination mismatch"), { code: "ENOTFOUND" });
      callback(error, "", 0);
      return;
    }

    if (options.all) {
      callback(null, matching);
      return;
    }

    callback(null, matching[0].address, matching[0].family);
  };
}

async function waitForAbortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new SafeFetchError("request timed out");

  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new SafeFetchError("request timed out"));
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([promise, aborted]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

async function cancelBody(response: UndiciResponse): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    throw new SafeFetchError("could not close response");
  }
}

async function readLimitedBody(
  response: UndiciResponse,
  maxBytes: number,
  signal: AbortSignal
): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    await cancelBody(response);
    throw new SafeFetchError("response exceeds the size limit");
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      if (signal.aborted) throw new SafeFetchError("request timed out");
      const { done, value } = await waitForAbortable(reader.read(), signal);
      if (done) break;

      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new SafeFetchError("response exceeds the size limit");
      }
      chunks.push(value);
    }
  } catch (error) {
    try {
      await reader.cancel();
    } catch {
      // Preserve the original read or size-limit failure.
    }
    if (signal.aborted) throw new SafeFetchError("request timed out");
    if (error instanceof SafeFetchError) throw error;
    throw new SafeFetchError("could not read response");
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function hasAcceptedContentType(
  response: UndiciResponse,
  options: SafeFetchOptions
): boolean {
  const contentType = response.headers.get("content-type");
  if (!contentType) return options.requireContentType !== true;
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  return options.acceptedContentTypes.includes(mediaType);
}

function removeCrossOriginHeaders(headers: Record<string, string>): Record<string, string> {
  const next = { ...headers };
  for (const key of Object.keys(next)) {
    if (["authorization", "cookie", "if-none-match", "if-modified-since"].includes(key.toLowerCase())) {
      delete next[key];
    }
  }
  return next;
}

export async function safeFetchText(
  rawUrl: string,
  options: SafeFetchOptions,
  dependencies: SafeFetchDependencies = {}
): Promise<SafeFetchTextResponse> {
  if (
    !Number.isFinite(options.maxBytes) ||
    options.maxBytes <= 0 ||
    !Number.isFinite(options.timeoutMs) ||
    options.timeoutMs <= 0 ||
    (options.connectionTimeoutMs !== undefined &&
      (!Number.isFinite(options.connectionTimeoutMs) || options.connectionTimeoutMs <= 0)) ||
    (options.maxRedirects !== undefined &&
      (!Number.isInteger(options.maxRedirects) || options.maxRedirects < 0))
  ) {
    throw new SafeFetchError("invalid request limits");
  }

  const maxRedirects = Math.min(options.maxRedirects ?? 3, 3);
  const resolver = dependencies.resolveHost ?? systemHostResolver;
  const fetcher = dependencies.fetcher ?? undiciFetch;
  let currentUrl = validateHttpUrl(rawUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
  const visited = new Set<string>();
  let requestHeaders = { ...options.headers };
  let redirectCount = 0;

  try {
    while (true) {
      if (visited.has(currentUrl.href)) throw new SafeFetchError("redirect loop detected");
      visited.add(currentUrl.href);

      const addresses = await resolvePublicAddresses(
        currentUrl.hostname,
        resolver,
        controller.signal
      );
      const agent = new Agent({
        connect: { lookup: createPinnedLookup(currentUrl.hostname, addresses) },
        connectTimeout: options.connectionTimeoutMs ?? 5_000,
        headersTimeout: options.timeoutMs,
        bodyTimeout: options.timeoutMs,
        maxResponseSize: options.maxBytes,
        connections: 1,
        pipelining: 0,
      });

      let redirectTarget: URL | undefined;
      let result: SafeFetchTextResponse | undefined;

      try {
        const response = await waitForAbortable(
          fetcher(currentUrl, {
            method: "GET",
            headers: requestHeaders,
            redirect: "manual",
            signal: controller.signal,
            dispatcher: agent,
          }),
          controller.signal
        );

        if (REDIRECT_STATUSES.has(response.status)) {
          const location = response.headers.get("location");
          if (!location) {
            await cancelBody(response);
            throw new SafeFetchError("redirect has no location");
          }

          let target: URL;
          try {
            target = validateHttpUrl(new URL(location, currentUrl));
          } catch (error) {
            await cancelBody(response);
            if (error instanceof SafeFetchError) throw error;
            throw new SafeFetchError("invalid redirect URL");
          }

          if (visited.has(target.href)) {
            await cancelBody(response);
            throw new SafeFetchError("redirect loop detected");
          }
          if (redirectCount >= maxRedirects) {
            await cancelBody(response);
            throw new SafeFetchError("too many redirects");
          }

          if (target.origin !== currentUrl.origin) {
            requestHeaders = removeCrossOriginHeaders(requestHeaders);
          }
          redirectTarget = target;
          redirectCount += 1;
          await cancelBody(response);
        } else if (response.status < 200 || response.status >= 300) {
          await cancelBody(response);
          result = {
            status: response.status,
            headers: response.headers,
            body: "",
            finalUrl: currentUrl.href,
          };
        } else {
          if (!hasAcceptedContentType(response, options)) {
            await cancelBody(response);
            throw new SafeFetchError("unexpected response content type");
          }
          const body = await readLimitedBody(response, options.maxBytes, controller.signal);
          result = {
            status: response.status,
            headers: response.headers,
            body,
            finalUrl: currentUrl.href,
          };
        }
      } catch (error) {
        if (error instanceof SafeFetchError) throw error;
        if (controller.signal.aborted) throw new SafeFetchError("request timed out");
        throw new SafeFetchError("request failed");
      } finally {
        try {
          await agent.close();
        } catch {
          agent.destroy();
          throw new SafeFetchError("could not close request connection");
        }
      }

      if (redirectTarget) {
        currentUrl = redirectTarget;
        continue;
      }
      if (result) return result;
      throw new SafeFetchError("request failed");
    }
  } finally {
    clearTimeout(timeout);
  }
}

import assert from "node:assert/strict";
import { Agent, Response } from "undici";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";
import type {
  HostResolver,
  SafeFetchDependencies,
  SafeFetchImplementation,
  SafeFetchOptions,
} from "../src/news/safe-http-fetch.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-safe-http-fetch");

const [
  { fetchFeed },
  { isSafeToFetch, readStoryPage },
  {
    createPinnedLookup,
    isPublicIpAddress,
    safeFetchText,
    SafeFetchError,
    validateHttpUrl,
  },
  { parseFeed },
] = await Promise.all([
  import("../src/news/fetch-feed.js"),
  import("../src/news/read-story-page.js"),
  import("../src/news/safe-http-fetch.js"),
  import("../src/news/parse-feed.js"),
]);

const publicV4 = { address: "93.184.216.34", family: 4 as const };
const publicV6 = { address: "2606:4700:4700::1111", family: 6 as const };
const baseOptions: SafeFetchOptions = {
  headers: { accept: "text/plain", "user-agent": "PIOS test" },
  acceptedContentTypes: ["text/plain", "application/rss+xml", "text/html"],
  maxBytes: 1024,
  timeoutMs: 500,
  maxRedirects: 3,
};

let passed = 0;

async function test(name: string, run: () => void | Promise<void>): Promise<void> {
  await run();
  passed += 1;
  console.log(`PASS ${name}`);
}

function response(
  body = "fixture",
  status = 200,
  headers: Record<string, string> = { "content-type": "text/plain" }
): Response {
  return new Response(body, { status, headers });
}

function queuedFetcher(responses: Response[], calls: URL[] = []): SafeFetchImplementation {
  return async (input, init) => {
    const requestUrl = typeof input === "string" ? input : "url" in input ? input.url : input.href;
    calls.push(new URL(requestUrl));
    assert.equal(init?.redirect, "manual");
    assert.ok(init?.dispatcher instanceof Agent);
    const next = responses.shift();
    assert.ok(next, "unexpected additional HTTP request");
    return next;
  };
}

const resolvePublic: HostResolver = async () => [publicV4];

function dependencies(
  responses: Response[],
  resolver: HostResolver = resolvePublic,
  calls: URL[] = []
): SafeFetchDependencies {
  return { resolveHost: resolver, fetcher: queuedFetcher(responses, calls) };
}

function isBlocked(url: string, resolver: HostResolver = resolvePublic): Promise<unknown> {
  return safeFetchText(url, baseOptions, dependencies([], resolver));
}

async function run(): Promise<void> {
  await test("public HTTP URL is fetched through a pinned dispatcher", async () => {
    const calls: URL[] = [];
    const result = await safeFetchText(
      "http://news.example.com/feed",
      baseOptions,
      dependencies([response("feed body")], resolvePublic, calls)
    );
    assert.equal(result.body, "feed body");
    assert.equal(calls[0]?.protocol, "http:");
  });

  await test("public HTTPS URL is fetched without weakening TLS", async () => {
    const calls: URL[] = [];
    const result = await safeFetchText(
      "https://news.example.com/feed",
      baseOptions,
      dependencies([response("secure body")], async () => [publicV6], calls)
    );
    assert.equal(result.body, "secure body");
    assert.equal(calls[0]?.protocol, "https:");
  });

  await test("public IPv4 and IPv6 are classified as routable", () => {
    assert.equal(isPublicIpAddress("8.8.8.8"), true);
    assert.equal(isPublicIpAddress("2606:4700:4700::1111"), true);
    assert.equal(isSafeToFetch("http://8.8.8.8/feed").safe, true);
    assert.equal(isSafeToFetch("https://[2606:4700:4700::1111]/feed").safe, true);
  });

  await test("localhost and local-name variants are rejected before lookup", async () => {
    const lookups: string[] = [];
    const resolver: HostResolver = async (host) => {
      lookups.push(host);
      return [publicV4];
    };
    for (const host of ["localhost", "api.localhost", "internal", "db.internal", "name.test"]) {
      await assert.rejects(isBlocked(`http://${host}/`), SafeFetchError);
    }
    assert.deepEqual(lookups, []);
  });

  await test("loopback, private, link-local, multicast, unspecified and reserved IPv4 are rejected", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.1.1",
      "100.64.0.1",
      "224.0.0.1",
      "0.0.0.0",
      "240.0.0.1",
      "192.0.2.1",
    ]) {
      assert.equal(isPublicIpAddress(address), false, address);
      assert.equal(isSafeToFetch(`http://${address}/`).safe, false, address);
    }
  });

  await test("loopback, unique-local, link-local and mapped-private IPv6 are rejected", () => {
    for (const address of [
      "::1",
      "fc00::1",
      "fe80::1",
      "ff02::1",
      "::",
      "2001:db8::1",
      "::ffff:192.168.1.1",
      "::ffff:127.0.0.1",
    ]) {
      assert.equal(isPublicIpAddress(address), false, address);
      assert.equal(isSafeToFetch(`http://[${address}]/`).safe, false, address);
    }
  });

  await test("hostname resolving to a private address is blocked before HTTP", async () => {
    let requested = false;
    const fetcher: SafeFetchImplementation = async () => {
      requested = true;
      return response();
    };
    await assert.rejects(
      safeFetchText("https://private.example.com/", baseOptions, {
        resolveHost: async () => [{ address: "10.1.2.3", family: 4 }],
        fetcher,
      }),
      /prohibited address/
    );
    assert.equal(requested, false);
  });

  await test("mixed public/private DNS answers are rejected as a whole", async () => {
    let requested = false;
    const fetcher: SafeFetchImplementation = async () => {
      requested = true;
      return response();
    };
    await assert.rejects(
      safeFetchText("https://mixed.example.com/", baseOptions, {
        resolveHost: async () => [publicV4, { address: "192.168.0.4", family: 4 }],
        fetcher,
      }),
      /prohibited address/
    );
    assert.equal(requested, false);
  });

  await test("validated DNS address is pinned and not looked up again after a changed answer", async () => {
    let resolverCalls = 0;
    const calls: URL[] = [];
    const resolver: HostResolver = async () => {
      resolverCalls += 1;
      return resolverCalls === 1 ? [publicV4] : [{ address: "127.0.0.1", family: 4 }];
    };
    await safeFetchText(
      "https://pinned.example.com/",
      baseOptions,
      dependencies([response()], resolver, calls)
    );
    assert.equal(resolverCalls, 1);
    assert.equal(calls.length, 1);

    const lookup = createPinnedLookup("pinned.example.com", [publicV4]);
    const pinned = await new Promise<{ address: string; family: number }>((resolve, reject) => {
      lookup("pinned.example.com", { family: 0, all: false }, (error, address, family) => {
        if (error) return reject(error);
        if (typeof address !== "string") return reject(new Error("expected one pinned address"));
        resolve({ address, family: family ?? 0 });
      });
    });
    assert.deepEqual(pinned, publicV4);
  });

  await test("redirects to localhost and private IPs are blocked before another request", async () => {
    for (const location of ["http://localhost/", "http://10.0.0.1/"]) {
      const calls: URL[] = [];
      await assert.rejects(
        safeFetchText(
          "https://start.example.com/",
          baseOptions,
          dependencies([response("redirect", 302, { location })], resolvePublic, calls)
        ),
        SafeFetchError
      );
      assert.equal(calls.length, 1);
    }
  });

  await test("redirect hostname resolving to a private address is blocked", async () => {
    const calls: URL[] = [];
    const resolver: HostResolver = async (host) =>
      host === "private.example.com"
        ? [{ address: "172.16.0.2", family: 4 }]
        : [publicV4];
    await assert.rejects(
      safeFetchText(
        "https://start.example.com/",
        baseOptions,
        dependencies(
          [response("redirect", 302, { location: "https://private.example.com/" })],
          resolver,
          calls
        )
      ),
      /prohibited address/
    );
    assert.equal(calls.length, 1);
  });

  await test("redirect loops and excessive redirects are rejected", async () => {
    const loopCalls: URL[] = [];
    await assert.rejects(
      safeFetchText(
        "https://loop.example.com/start",
        baseOptions,
        dependencies(
          [
            response("redirect", 302, { location: "/again" }),
            response("redirect", 302, { location: "/start" }),
          ],
          resolvePublic,
          loopCalls
        )
      ),
      /redirect loop/
    );
    assert.equal(loopCalls.length, 2);

    const redirectResponses = ["/1", "/2", "/3"].map((location) =>
      response("redirect", 302, { location })
    );
    const tooManyCalls: URL[] = [];
    await assert.rejects(
      safeFetchText(
        "https://many.example.com/start",
        { ...baseOptions, maxRedirects: 2 },
        dependencies(redirectResponses, resolvePublic, tooManyCalls)
      ),
      /too many redirects/
    );
    assert.equal(tooManyCalls.length, 3);
  });

  await test("unsupported and malformed redirect URLs are rejected", async () => {
    for (const location of ["ftp://files.example.com/", "http://[bad"]) {
      await assert.rejects(
        safeFetchText(
          "https://start.example.com/",
          baseOptions,
          dependencies([response("redirect", 302, { location })])
        ),
        SafeFetchError
      );
    }
    assert.throws(() => validateHttpUrl("file:///etc/passwd"), SafeFetchError);
    assert.throws(() => validateHttpUrl("https://user:pass@example.com"), SafeFetchError);
    assert.throws(() => validateHttpUrl("https://example.com:8443"), SafeFetchError);
  });

  await test("oversized streamed responses are canceled and rejected", async () => {
    let canceled = false;
    let chunks = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks += 1;
        controller.enqueue(new TextEncoder().encode("123"));
      },
      cancel() {
        canceled = true;
      },
    });
    const fetcher = queuedFetcher([
      new Response(body, { headers: { "content-type": "text/plain" } }),
    ]);
    await assert.rejects(
      safeFetchText(
        "https://large.example.com/",
        { ...baseOptions, maxBytes: 4 },
        { resolveHost: resolvePublic, fetcher }
      ),
      /size limit/
    );
    assert.equal(canceled, true);
  });

  await test("overall request timeout aborts a stalled request", async () => {
    const fetcher: SafeFetchImplementation = (_input, init) =>
      new Promise((_, reject) => {
        const abort = () => reject(new Error("aborted"));
        if (init?.signal?.aborted) abort();
        else init?.signal?.addEventListener("abort", abort, { once: true });
      });
    await assert.rejects(
      safeFetchText(
        "https://slow.example.com/",
        { ...baseOptions, timeoutMs: 10 },
        { resolveHost: resolvePublic, fetcher }
      ),
      /timed out/
    );
  });

  await test("feed path enforces XML content types and parses a permitted feed", async () => {
    const xml =
      '<rss version="2.0"><channel><item><title>Test story</title><link>https://story.example.com/a</link></item></channel></rss>';
    const result = await fetchFeed(
      "https://feed.example.com/rss",
      { etag: '"v1"', lastModified: null },
      dependencies([response(xml, 200, { "content-type": "application/rss+xml; charset=utf-8" })])
    );
    assert.equal(result.status, 200);
    assert.equal(parseFeed(result.body).length, 1);
    assert.equal(
      (await fetchFeed(
        "https://feed.example.com/rss",
        { etag: null, lastModified: null },
        dependencies([response("<html/>", 200, { "content-type": "text/html" })])
      ).catch((error: unknown) => error instanceof SafeFetchError)),
      true
    );
  });

  await test("article path rejects unexpected content types and reads a permitted page", async () => {
    const badType = await readStoryPage("https://page.example.com/", {
      resolveHost: resolvePublic,
      fetcher: queuedFetcher([response("{}", 200, { "content-type": "application/json" })]),
    });
    assert.deepEqual(badType, { ok: false, reason: "unexpected response content type" });

    const paragraph = "A detailed report describes this event, its background, and the observed result. ";
    const html = `<article><h1>Example report</h1><p>${paragraph.repeat(5)}</p></article>`;
    const page = await readStoryPage("https://page.example.com/story", {
      resolveHost: resolvePublic,
      fetcher: queuedFetcher([
        response(html, 200, { "content-type": "text/html; charset=utf-8" }),
      ]),
    });
    assert.equal(page.ok, true);
    if (page.ok) {
      assert.match(page.text, /detailed report describes this event/);
      assert.equal(page.finalUrl, "https://page.example.com/story");
    }
  });

  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log(`\n${passed} security checks passed (0 outbound HTTP requests)`);
}

run()
  .catch((error: unknown) => {
    console.error("security test failure:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    fetchTrap.restore();
  });

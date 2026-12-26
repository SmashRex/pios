import {
  safeFetchText,
  type SafeFetchDependencies,
  type SafeFetchTextResponse,
} from "./safe-http-fetch.js";

export const MAX_FEED_BYTES = 8_000_000;
const ACCEPTED_FEED_TYPES = [
  "application/atom+xml",
  "application/rdf+xml",
  "application/rss+xml",
  "application/xml",
  "text/plain",
  "text/xml",
];

export function fetchFeed(
  feedUrl: string,
  validators: { etag: string | null; lastModified: string | null },
  dependencies?: SafeFetchDependencies
): Promise<SafeFetchTextResponse> {
  const headers: Record<string, string> = {
    "user-agent": "PersonalIntelligenceOS/0.1 (personal research project)",
    accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
  };
  if (validators.etag) headers["if-none-match"] = validators.etag;
  if (validators.lastModified) headers["if-modified-since"] = validators.lastModified;

  return safeFetchText(
    feedUrl,
    {
      headers,
      acceptedContentTypes: ACCEPTED_FEED_TYPES,
      maxBytes: MAX_FEED_BYTES,
      timeoutMs: 20_000,
      connectionTimeoutMs: 5_000,
      maxRedirects: 3,
    },
    dependencies
  );
}

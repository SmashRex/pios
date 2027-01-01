import { XMLParser } from "fast-xml-parser";
import { htmlToPlainText } from "../../news/feed-item-cleanup.js";
import { safeFetchText, validateHttpUrl, type SafeFetchDependencies } from "../../news/safe-http-fetch.js";
import { redactSensitiveText } from "../../security/redact-error.js";

export type LiveSearchResult = {
  title: string;
  url: string;
  publisher: string;
  publishedAt: string | null;
  retrievedAt: string;
  snippet: string;
  sourceType: "official_preprint_archive" | "scholarly_metadata_index" | "web_search";
  retrievalMethod: "live_api_arxiv" | "live_api_crossref" | "live_api_tavily";
  retrievalStatus: "discovered";
  evidenceStatus: "discovered_snippet";
  relevance: number;
};

export type LiveSearchResponse = {
  providerId: string;
  available: boolean;
  results: LiveSearchResult[];
  error: string | null;
};

export interface LiveSearchProvider {
  readonly id: string;
  readonly label: string;
  isConfigured(): boolean;
  search(query: string, options?: { limit?: number; now?: Date }): Promise<LiveSearchResponse>;
}

const xmlParser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });

function toArray<T>(val: T | T[] | undefined): T[] {
  if (!val) return [];
  return Array.isArray(val) ? val : [val];
}

function cleanText(value: string, maxLength: number): string | null {
  const cleaned = htmlToPlainText(value, maxLength);
  if (!cleaned) return null;
  const text = cleaned
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim();
  return text.length > 0 ? text : null;
}

export class ArxivLiveSearchProvider implements LiveSearchProvider {
  readonly id = "arxiv";
  readonly label = "arXiv Official Search API";

  constructor(private readonly deps: SafeFetchDependencies = {}) {}

  isConfigured(): boolean {
    return true;
  }

  async search(query: string, options: { limit?: number; now?: Date } = {}): Promise<LiveSearchResponse> {
    const cleanQuery = query.trim().slice(0, 200);
    const limit = Math.max(1, Math.min(10, options.limit ?? 5));
    const nowIso = (options.now ?? new Date()).toISOString();
    if (cleanQuery.length < 2) {
      return { providerId: this.id, available: true, results: [], error: "Query must be at least 2 characters" };
    }
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(cleanQuery)}&start=0&max_results=${limit}&sortBy=relevance&sortOrder=descending`;
    try {
      const res = await safeFetchText(
        url,
        {
          headers: {
            "user-agent": "PersonalIntelligenceOS/1.0 (+research-discovery)",
            accept: "application/atom+xml, application/xml, text/xml",
          },
          acceptedContentTypes: ["application/atom+xml", "application/xml", "text/xml"],
          maxBytes: 1_000_000,
          timeoutMs: 10_000,
        },
        this.deps
      );
      if (res.status < 200 || res.status >= 300) {
        return { providerId: this.id, available: true, results: [], error: `arXiv API returned HTTP ${res.status}` };
      }
      return {
        providerId: this.id,
        available: true,
        results: parseArxivAtomXml(res.body, nowIso, limit),
        error: null,
      };
    } catch (err) {
      return {
        providerId: this.id,
        available: true,
        results: [],
        error: err instanceof Error ? redactSensitiveText(err, { maxLength: 200 }) : "arXiv query failed",
      };
    }
  }
}

export function parseArxivAtomXml(xml: string, retrievedAt: string, limit = 5): LiveSearchResult[] {
  const parsed = xmlParser.parse(xml) as {
    feed?: { entry?: unknown };
  };
  const entries = toArray(parsed.feed?.entry as Array<Record<string, unknown>> | Record<string, unknown> | undefined);
  const out: LiveSearchResult[] = [];
  for (let i = 0; i < entries.length && out.length < limit; i += 1) {
    const entry = entries[i]!;
    const rawTitle = typeof entry.title === "string" ? entry.title : String((entry.title as { "#text"?: string })?.["#text"] ?? "");
    const title = cleanText(rawTitle, 240);
    const idUrl = typeof entry.id === "string" ? entry.id.trim() : "";
    let validUrl: string | null = null;
    try {
      validUrl = idUrl ? validateHttpUrl(idUrl).href : null;
    } catch {
      validUrl = null;
    }
    if (!title || !validUrl) continue;
    const rawSummary = typeof entry.summary === "string" ? entry.summary : "";
    const snippet = cleanText(rawSummary, 400) ?? title;
    const publishedAt = typeof entry.published === "string" ? entry.published : null;
    out.push({
      title,
      url: validUrl,
      publisher: "arXiv",
      publishedAt,
      retrievedAt,
      snippet,
      sourceType: "official_preprint_archive",
      retrievalMethod: "live_api_arxiv",
      retrievalStatus: "discovered",
      evidenceStatus: "discovered_snippet",
      relevance: Math.max(0.1, 1 - i * 0.1),
    });
  }
  return out;
}

export class CrossrefLiveSearchProvider implements LiveSearchProvider {
  readonly id = "crossref";
  readonly label = "Crossref Works Metadata API";

  constructor(private readonly deps: SafeFetchDependencies = {}) {}

  isConfigured(): boolean {
    return true;
  }

  async search(query: string, options: { limit?: number; now?: Date } = {}): Promise<LiveSearchResponse> {
    const cleanQuery = query.trim().slice(0, 200);
    const limit = Math.max(1, Math.min(10, options.limit ?? 5));
    const nowIso = (options.now ?? new Date()).toISOString();
    if (cleanQuery.length < 2) {
      return { providerId: this.id, available: true, results: [], error: "Query must be at least 2 characters" };
    }
    const url = `https://api.crossref.org/works?query=${encodeURIComponent(cleanQuery)}&rows=${limit}`;
    try {
      const res = await safeFetchText(
        url,
        {
          headers: {
            "user-agent": "PersonalIntelligenceOS/1.0 (+research-discovery)",
            accept: "application/json",
          },
          acceptedContentTypes: ["application/json"],
          maxBytes: 1_500_000,
          timeoutMs: 10_000,
        },
        this.deps
      );
      if (res.status < 200 || res.status >= 300) {
        return { providerId: this.id, available: true, results: [], error: `Crossref API returned HTTP ${res.status}` };
      }
      return {
        providerId: this.id,
        available: true,
        results: parseCrossrefJson(res.body, nowIso, limit),
        error: null,
      };
    } catch (err) {
      return {
        providerId: this.id,
        available: true,
        results: [],
        error: err instanceof Error ? redactSensitiveText(err, { maxLength: 200 }) : "Crossref query failed",
      };
    }
  }
}

export function parseCrossrefJson(rawJson: string, retrievedAt: string, limit = 5): LiveSearchResult[] {
  const parsed = JSON.parse(rawJson) as {
    message?: {
      items?: Array<{
        title?: string[];
        URL?: string;
        DOI?: string;
        publisher?: string;
        "container-title"?: string[];
        created?: { "date-time"?: string };
        abstract?: string;
      }>;
    };
  };
  const items = parsed.message?.items ?? [];
  const out: LiveSearchResult[] = [];
  for (let i = 0; i < items.length && out.length < limit; i += 1) {
    const item = items[i]!;
    const title = cleanText(item.title?.[0] ?? "", 240);
    const rawUrl = item.URL ?? (item.DOI ? `https://doi.org/${item.DOI}` : "");
    let validUrl: string | null = null;
    try {
      validUrl = rawUrl ? validateHttpUrl(rawUrl).href : null;
    } catch {
      validUrl = null;
    }
    if (!title || !validUrl) continue;
    const publisher = cleanText(item["container-title"]?.[0] ?? item.publisher ?? "Crossref", 100) ?? "Crossref";
    const snippet = cleanText(item.abstract ?? `DOI: ${item.DOI ?? validUrl}`, 400) ?? title;
    out.push({
      title,
      url: validUrl,
      publisher,
      publishedAt: item.created?.["date-time"] ?? null,
      retrievedAt,
      snippet,
      sourceType: "scholarly_metadata_index",
      retrievalMethod: "live_api_crossref",
      retrievalStatus: "discovered",
      evidenceStatus: "discovered_snippet",
      relevance: Math.max(0.1, 1 - i * 0.1),
    });
  }
  return out;
}

export class UnconfiguredWebSearchProvider implements LiveSearchProvider {
  readonly id = "web_unconfigured";
  readonly label = "General Web Search (Unconfigured)";

  isConfigured(): boolean {
    return false;
  }

  async search(): Promise<LiveSearchResponse> {
    return {
      providerId: this.id,
      available: false,
      results: [],
      error: "Live general web search is not configured (no general web search provider is enabled).",
    };
  }
}

export function selectWebSearchProvider(): LiveSearchProvider {
  return new UnconfiguredWebSearchProvider();
}

import { XMLParser } from "fast-xml-parser";
import { config } from "../../config.js";
import { htmlToPlainText } from "../../news/feed-item-cleanup.js";
import { safeFetchText, validateHttpUrl, type SafeFetchDependencies } from "../../news/safe-http-fetch.js";

export type LiveSearchResult = {
  title: string;
  url: string;
  publisher: string;
  publishedAt: string | null;
  retrievedAt: string;
  snippet: string;
  sourceType: "official_preprint_archive" | "scholarly_metadata_index" | "web_search";
  retrievalMethod: "live_api_arxiv" | "live_api_crossref" | "live_api_tavily" | "live_api_brave";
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
        error: err instanceof Error ? err.message : "arXiv query failed",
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
        error: err instanceof Error ? err.message : "Crossref query failed",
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

export class BraveLiveSearchProvider implements LiveSearchProvider {
  readonly id = "brave";
  readonly label = "Brave Web Search API";

  constructor(
    private readonly apiKey = config.BRAVE_SEARCH_API_KEY,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async search(query: string, options: { limit?: number; now?: Date } = {}): Promise<LiveSearchResponse> {
    if (!this.apiKey) {
      return {
        providerId: this.id,
        available: false,
        results: [],
        error: "BRAVE_SEARCH_API_KEY is not configured.",
      };
    }
    const limit = Math.max(1, Math.min(10, options.limit ?? 5));
    const nowIso = (options.now ?? new Date()).toISOString();
    const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query.trim())}&count=${limit}`;
    try {
      const response = await this.fetchFn(url, {
        headers: {
          "X-Subscription-Token": this.apiKey,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        return { providerId: this.id, available: true, results: [], error: `Brave Search returned HTTP ${response.status}` };
      }
      const data = (await response.json()) as {
        web?: { results?: Array<{ title?: string; url?: string; description?: string; age?: string; profile?: { name?: string } }> };
      };
      const results: LiveSearchResult[] = [];
      for (const [idx, row] of (data.web?.results ?? []).entries()) {
        const title = cleanText(row.title ?? "", 240);
        if (!title || !row.url) continue;
        try {
          const valid = validateHttpUrl(row.url).href;
          results.push({
            title,
            url: valid,
            publisher: row.profile?.name ?? new URL(valid).hostname,
            publishedAt: row.age ?? null,
            retrievedAt: nowIso,
            snippet: cleanText(row.description ?? "", 400) ?? title,
            sourceType: "web_search",
            retrievalMethod: "live_api_brave",
            retrievalStatus: "discovered",
            evidenceStatus: "discovered_snippet",
            relevance: Math.max(0.1, 1 - idx * 0.1),
          });
        } catch {
          // Skip invalid URLs
        }
      }
      return { providerId: this.id, available: true, results: results.slice(0, limit), error: null };
    } catch (err) {
      return {
        providerId: this.id,
        available: true,
        results: [],
        error: err instanceof Error ? err.message : "Brave Search request failed",
      };
    }
  }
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
      error: "Live general web search is not configured (no BRAVE_SEARCH_API_KEY or TAVILY_API_KEY).",
    };
  }
}

export function selectWebSearchProvider(): LiveSearchProvider {
  if (config.BRAVE_SEARCH_API_KEY) return new BraveLiveSearchProvider(config.BRAVE_SEARCH_API_KEY);
  return new UnconfiguredWebSearchProvider();
}

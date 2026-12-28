import type { BriefCategory } from "../../brief/brief-categories.js";
import { readStoryPage } from "../../news/read-story-page.js";
import { searchStoredNews, type StoredNewsMatch } from "../interaction/stored-news-search.js";
import {
  ArxivLiveSearchProvider,
  CrossrefLiveSearchProvider,
  selectWebSearchProvider,
  type LiveSearchProvider,
  type LiveSearchResponse,
} from "./live-search-provider.js";

export type AcquisitionChannelReport = {
  storedMatches: StoredNewsMatch[];
  liveAcademic: LiveSearchResponse | null;
  liveWeb: LiveSearchResponse | null;
  evidenceBasis: "stored_only" | "stored_plus_live_academic" | "stored_plus_live_web";
};

/**
 * Separates (A) stored-news search from (B) explicit live search/discovery and
 * (C) deep investigation of specific URLs via SSRF-safe page fetching.
 */
export async function acquireIntelligence(
  options: {
    query: string;
    since: Date;
    until: Date;
    category?: BriefCategory | null;
    storedLimit?: number;
    includeLiveAcademic?: boolean;
    includeLiveWeb?: boolean;
  },
  deps: {
    searchStored?: typeof searchStoredNews;
    academicProvider?: LiveSearchProvider;
    webProvider?: LiveSearchProvider;
  } = {}
): Promise<AcquisitionChannelReport> {
  const searchStored = deps.searchStored ?? searchStoredNews;
  const storedMatches = await searchStored({
    since: options.since,
    until: options.until,
    category: options.category,
    topic: options.query,
    limit: options.storedLimit ?? 8,
  });

  let liveAcademic: LiveSearchResponse | null = null;
  if (options.includeLiveAcademic) {
    const arxiv = deps.academicProvider ?? new ArxivLiveSearchProvider();
    liveAcademic = await arxiv.search(options.query, { limit: 4 });
    if (liveAcademic.results.length === 0 && !deps.academicProvider) {
      const crossref = new CrossrefLiveSearchProvider();
      const crRes = await crossref.search(options.query, { limit: 4 });
      if (crRes.results.length > 0 || !liveAcademic.error) {
        liveAcademic = crRes;
      }
    }
  }

  let liveWeb: LiveSearchResponse | null = null;
  if (options.includeLiveWeb) {
    const web = deps.webProvider ?? selectWebSearchProvider();
    liveWeb = await web.search(options.query, { limit: 4 });
  }

  const evidenceBasis =
    liveWeb && liveWeb.available && liveWeb.results.length > 0
      ? "stored_plus_live_web"
      : liveAcademic && liveAcademic.available && liveAcademic.results.length > 0
        ? "stored_plus_live_academic"
        : "stored_only";

  return {
    storedMatches,
    liveAcademic,
    liveWeb,
    evidenceBasis,
  };
}

export async function deepInvestigateUrl(url: string) {
  const result = await readStoryPage(url);
  if (!result.ok) {
    return {
      url,
      extractedText: null,
      retrievalStatus: "discovered" as const,
      evidenceStatus: "title_only" as const,
      reason: result.reason,
    };
  }
  return {
    url,
    extractedText: result.text,
    retrievalStatus: "extracted" as const,
    evidenceStatus: "page_extracted" as const,
    finalUrl: result.finalUrl,
    truncated: result.truncated,
  };
}

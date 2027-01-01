import { eq } from "drizzle-orm";
import { isDatabaseConfigured } from "../../config.js";
import { db } from "../../db/client.js";
import { newsSources, type SourceReviewStatus } from "../../db/schema.js";
import { parseFeed } from "../../news/parse-feed.js";
import { fetchHtmlIndex, parseHtmlIndex } from "../../news/parse-html-index.js";
import { safeFetchText, validateHttpUrl, type SafeFetchDependencies } from "../../news/safe-http-fetch.js";
import { redactSensitiveText } from "../../security/redact-error.js";

const ALLOWED_TRANSITIONS: Record<SourceReviewStatus, readonly SourceReviewStatus[]> = {
  DISCOVERED: ["ASSESSED", "SUSPENDED"],
  ASSESSED: ["APPROVED", "SUSPENDED"],
  APPROVED: ["MONITORED", "SUSPENDED"],
  MONITORED: ["SUSPENDED", "ASSESSED"],
  SUSPENDED: ["ASSESSED", "APPROVED"],
};

export function canTransitionSourceReviewStatus(
  from: SourceReviewStatus,
  to: SourceReviewStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export type SourceAssessmentResult = {
  url: string;
  validUrl: boolean;
  detectedMethod: "rss_atom" | "static_html_index" | "blocked_or_unavailable";
  httpStatus: number | null;
  sampleItemCount: number;
  knownLimitations: string | null;
};

/**
 * Safely probes a candidate source URL using SSRF-protected safeFetchText without
 * automatically enabling or mutating production monitoring status.
 */
export async function assessDiscoveredSource(
  rawUrl: string,
  deps: SafeFetchDependencies = {}
): Promise<SourceAssessmentResult> {
  let validUrl: URL;
  try {
    validUrl = validateHttpUrl(rawUrl);
  } catch (err) {
    return {
      url: rawUrl,
      validUrl: false,
      detectedMethod: "blocked_or_unavailable",
      httpStatus: null,
      sampleItemCount: 0,
      knownLimitations: redactSensitiveText(err, { maxLength: 200 }),
    };
  }

  try {
    const xmlRes = await safeFetchText(
      validUrl.href,
      {
        headers: {
          "user-agent": "PersonalIntelligenceOS/1.0 (+source-assessment)",
          accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html",
        },
        acceptedContentTypes: [
          "application/rss+xml",
          "application/atom+xml",
          "application/xml",
          "text/xml",
          "text/html",
        ],
        maxBytes: 1_500_000,
        timeoutMs: 10_000,
      },
      deps
    );
    if (xmlRes.status < 200 || xmlRes.status >= 300) {
      return {
        url: xmlRes.finalUrl,
        validUrl: true,
        detectedMethod: "blocked_or_unavailable",
        httpStatus: xmlRes.status,
        sampleItemCount: 0,
        knownLimitations: `Upstream returned HTTP ${xmlRes.status}`,
      };
    }

    if (/<(rss|feed|RDF)\b/i.test(xmlRes.body.slice(0, 800))) {
      const parsed = parseFeed(xmlRes.body);
      return {
        url: xmlRes.finalUrl,
        validUrl: true,
        detectedMethod: "rss_atom",
        httpStatus: xmlRes.status,
        sampleItemCount: parsed.length,
        knownLimitations:
          xmlRes.finalUrl !== validUrl.href ? `Redirects to ${redactSensitiveText(xmlRes.finalUrl, { maxLength: 220 })}` : null,
      };
    }

    const htmlRes = await fetchHtmlIndex(xmlRes.finalUrl, deps).catch(() => xmlRes);
    const items = parseHtmlIndex(htmlRes.body, htmlRes.finalUrl, 20);
    return {
      url: htmlRes.finalUrl,
      validUrl: true,
      detectedMethod: items.length > 0 ? "static_html_index" : "blocked_or_unavailable",
      httpStatus: htmlRes.status,
      sampleItemCount: items.length,
      knownLimitations:
        items.length > 0
          ? "No RSS/Atom XML feed detected; requires static HTML index parsing without guaranteed publish timestamps."
          : "Returned HTML without parsable RSS/Atom XML or static article links (may be JS-rendered SPA).",
    };
  } catch (err) {
    return {
      url: validUrl.href,
      validUrl: true,
      detectedMethod: "blocked_or_unavailable",
      httpStatus: null,
      sampleItemCount: 0,
      knownLimitations: err instanceof Error ? redactSensitiveText(err, { maxLength: 200 }) : "Probe failed",
    };
  }
}

export async function transitionSourceReviewStatus(
  sourceId: string,
  nextStatus: SourceReviewStatus,
  notes?: string
): Promise<{ updated: boolean; error?: string }> {
  if (!isDatabaseConfigured) return { updated: false, error: "Database disabled" };
  const rows = await db
    .select({ id: newsSources.id, reviewStatus: newsSources.reviewStatus })
    .from(newsSources)
    .where(eq(newsSources.id, sourceId))
    .limit(1);
  const current = rows[0];
  if (!current) return { updated: false, error: "Source not found" };
  if (!canTransitionSourceReviewStatus(current.reviewStatus, nextStatus)) {
    return {
      updated: false,
      error: `Invalid lifecycle transition from ${current.reviewStatus} to ${nextStatus}`,
    };
  }
  await db
    .update(newsSources)
    .set({
      reviewStatus: nextStatus,
      ...(notes !== undefined ? { knownLimitations: notes } : {}),
    })
    .where(eq(newsSources.id, sourceId));
  return { updated: true };
}

export type NigerianSourceDiagnostic = {
  name: string;
  url: string;
  status: "active_rss" | "rss_redirect_html_broken" | "candidate_verified_rss" | "candidate_blocked_waf" | "candidate_html_only";
  notes: string;
};

/**
 * Verified diagnostic catalog from live read-only probes (2026-12-26).
 * Candidate sources are NOT auto-enabled without owner review/approval.
 */
export const NIGERIAN_SOURCE_DIAGNOSTICS: readonly NigerianSourceDiagnostic[] = [
  {
    name: "FMCIDE Nigeria",
    url: "https://fmcide.gov.ng/feed/",
    status: "active_rss",
    notes: "Active official Tier 1 RSS feed (HTTP 200 application/rss+xml).",
  },
  {
    name: "TechCabal",
    url: "https://techcabal.com/feed/",
    status: "active_rss",
    notes: "Active reputable Tier 2 tech press RSS feed (HTTP 200 application/rss+xml).",
  },
  {
    name: "NITDA",
    url: "https://nitda.gov.ng/feed/",
    status: "rss_redirect_html_broken",
    notes: "Redirects to https://nitda.gov.ng/media/news (text/html). Left enabled pending owner decision; do not disable automatically.",
  },
  {
    name: "Nairametrics",
    url: "https://nairametrics.com/feed/",
    status: "candidate_verified_rss",
    notes: "Candidate Nigerian business/fintech/policy RSS feed verified (HTTP 200 application/rss+xml); awaiting owner approval to add.",
  },
  {
    name: "TechNext Nigeria",
    url: "https://technext24.com/feed/",
    status: "candidate_verified_rss",
    notes: "Candidate Nigerian technology/startup RSS feed verified (HTTP 200 application/rss+xml); awaiting owner approval to add.",
  },
  {
    name: "NDPC Nigeria",
    url: "https://ndpc.gov.ng/",
    status: "candidate_blocked_waf",
    notes: "Returns HTTP 403 WAF challenge on automated fetch; deferred until an official accessible feed or RSS bridge exists.",
  },
  {
    name: "NCC Nigeria",
    url: "https://ncc.gov.ng/",
    status: "candidate_html_only",
    notes: "Publishes HTML portal without verified XML RSS/Atom endpoint; requires custom HTML assessment before onboarding.",
  },
];

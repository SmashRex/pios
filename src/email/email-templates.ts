import type { BriefCategory } from "../brief/brief-categories.js";
import type { BriefItemDetails } from "../brief/load-brief-items.js";

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function wrapHtmlLayout(title: string, subtitle: string, bodyHtml: string, footer: string): string {
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title></head>`,
    '<body style="margin:0;padding:24px;background:#f8fafc;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;line-height:1.55;">',
    '<div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;padding:28px;">',
    `<div style="border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:20px;">`,
    `<div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#475569;font-weight:600;">Personal Intelligence OS</div>`,
    `<h1 style="margin:6px 0 4px;font-size:21px;color:#0f172a;">${escapeHtml(title)}</h1>`,
    `<div style="font-size:13px;color:#64748b;">${escapeHtml(subtitle)}</div>`,
    "</div>",
    bodyHtml,
    `<div style="margin-top:26px;padding-top:14px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;">${escapeHtml(footer)}</div>`,
    "</div></body></html>",
  ].join("");
}

export function renderTestEmail(timestampIso: string, timeZone: string): RenderedEmail {
  const subject = `PIOS Email Reactivation Check (${timestampIso.slice(0, 10)})`;
  const text = [
    "Personal Intelligence OS — Email Delivery Verification",
    "",
    `Timestamp (UTC): ${timestampIso}`,
    `Configured owner timezone: ${timeZone}`,
    "",
    "This test message confirms Resend API integration, HTML + plain-text formatting, idempotency key tracking, and email_deliveries persistence.",
    "",
    "No action is required.",
  ].join("\n");

  const bodyHtml = [
    '<p style="margin:0 0 12px;">Resend API integration is active and verified.</p>',
    '<ul style="margin:0 0 16px;padding-left:20px;color:#334155;">',
    `<li><strong>Timestamp (UTC):</strong> ${escapeHtml(timestampIso)}</li>`,
    `<li><strong>Owner Timezone:</strong> ${escapeHtml(timeZone)}</li>`,
    "<li><strong>Capabilities verified:</strong> HTML &amp; plain-text rendering, idempotency keys, and delivery status tracking.</li>",
    "</ul>",
  ].join("");

  return {
    subject,
    text,
    html: wrapHtmlLayout(
      "Email Delivery Verification",
      `Verified at ${timestampIso}`,
      bodyHtml,
      "Sent by Personal Intelligence OS automated email verification."
    ),
  };
}

export function renderDailyBriefEmail(options: {
  dateKey: string;
  plainText: string;
  items?: BriefItemDetails[];
}): RenderedEmail {
  const subject = `PIOS Daily Brief — ${options.dateKey}`;
  const items = options.items ?? [];

  if (items.length === 0) {
    const cleanText = options.plainText.replace(/\*\*([^*\n]+)\*\*/g, "$1");
    const paragraphs = cleanText
      .split(/\n{2,}/)
      .map((block) => `<p style="margin:0 0 12px;">${escapeHtml(block).replaceAll("\n", "<br>")}</p>`)
      .join("");
    return {
      subject,
      text: cleanText,
      html: wrapHtmlLayout(
        `Daily Brief · ${options.dateKey}`,
        "Stored RSS/Atom Intelligence Summary",
        paragraphs,
        "Built from stored PIOS feeds only. Reply in Telegram for follow-up analysis."
      ),
    };
  }

  const textLines = [
    `Personal Intelligence OS — Daily Brief (${options.dateKey})`,
    "",
    ...items.map((item) => {
      const cat = item.category ?? "World";
      const safeUrl = safeHttpUrl(item.url);
      const dateStr = item.publishedAt ? item.publishedAt.toISOString().slice(0, 10) : "date unknown";
      return `${item.position}. [${cat}] ${item.line ?? item.title}\n   Source: ${item.source} (${dateStr})${safeUrl ? `\n   Link: ${safeUrl}` : ""}`;
    }),
    "",
    "Compiled strictly from stored PIOS RSS/Atom feeds.",
  ];

  const grouped = new Map<string, BriefItemDetails[]>();
  for (const item of items) {
    const cat = item.category ?? "World";
    const bucket = grouped.get(cat) ?? [];
    bucket.push(item);
    grouped.set(cat, bucket);
  }

  const sectionsHtml = [...grouped.entries()]
    .map(([category, groupItems]) => {
      const rows = groupItems
        .map((item) => {
          const safeUrl = safeHttpUrl(item.url);
          const headline = escapeHtml(item.title);
          const summary = item.line ? escapeHtml(item.line) : "";
          const meta = `${escapeHtml(item.source)}${item.publishedAt ? ` · ${escapeHtml(item.publishedAt.toISOString().slice(0, 10))}` : ""}`;
          return [
            '<li style="margin-bottom:14px;">',
            safeUrl
              ? `<a href="${escapeHtml(safeUrl)}" style="color:#0f172a;font-weight:600;text-decoration:none;">${item.position}. ${headline}</a>`
              : `<span style="font-weight:600;">${item.position}. ${headline}</span>`,
            summary ? `<div style="margin-top:3px;color:#334155;font-size:14px;">${summary}</div>` : "",
            `<div style="margin-top:2px;color:#64748b;font-size:12px;">${meta}</div>`,
            "</li>",
          ].join("");
        })
        .join("");
      return `<h2 style="margin:18px 0 8px;font-size:15px;color:#1e293b;border-bottom:1px solid #f1f5f9;padding-bottom:4px;">${escapeHtml(category)}</h2><ol style="margin:0;padding-left:20px;list-style:none;">${rows}</ol>`;
    })
    .join("");

  return {
    subject,
    text: textLines.join("\n"),
    html: wrapHtmlLayout(
      `Daily Brief · ${options.dateKey}`,
      `${items.length} curated stories from stored feeds`,
      sectionsHtml,
      "Compiled from verified PIOS stored feeds. Reply in Telegram to explain any story."
    ),
  };
}

export type WeeklyDigestStory = {
  title: string;
  source: string;
  url: string;
  category: BriefCategory;
  publishedAt: Date | null;
  summary: string | null;
};

export function renderWeeklyDigestEmail(options: {
  weekLabel: string;
  stories: WeeklyDigestStory[];
  watcherMatchCounts: Array<{ watcherName: string; count: number }>;
  totalCollectedCount: number;
}): RenderedEmail {
  const subject = `PIOS Weekly Intelligence Digest — ${options.weekLabel}`;
  const grouped = new Map<BriefCategory, WeeklyDigestStory[]>();
  for (const story of options.stories) {
    const arr = grouped.get(story.category) ?? [];
    arr.push(story);
    grouped.set(story.category, arr);
  }

  const textLines = [
    `Personal Intelligence OS — Weekly Digest (${options.weekLabel})`,
    `Stored stories ingested in period: ${options.totalCollectedCount}`,
    "",
  ];

  if (options.stories.length === 0) {
    textLines.push("No notable stored stories were collected during this weekly window.");
  } else {
    for (const [cat, items] of grouped) {
      textLines.push(`== ${cat} ==`);
      items.forEach((item, idx) => {
        const safeUrl = safeHttpUrl(item.url);
        const datePart = item.publishedAt ? item.publishedAt.toISOString().slice(0, 10) : "date unknown";
        textLines.push(`${idx + 1}. ${item.title} (${item.source}, ${datePart})`);
        if (item.summary) textLines.push(`   ${item.summary.replace(/\s+/g, " ").trim().slice(0, 200)}`);
        if (safeUrl) textLines.push(`   Link: ${safeUrl}`);
      });
      textLines.push("");
    }
  }

  if (options.watcherMatchCounts.length > 0) {
    textLines.push("== Topic Watcher Highlights ==");
    for (const w of options.watcherMatchCounts) {
      textLines.push(`- ${w.watcherName}: ${w.count} match(es)`);
    }
  }

  const storiesHtml =
    options.stories.length === 0
      ? '<p style="color:#475569;">No stored stories matched the weekly digest window.</p>'
      : [...grouped.entries()]
          .map(([cat, items]) => {
            const lis = items
              .map((item) => {
                const safeUrl = safeHttpUrl(item.url);
                const datePart = item.publishedAt ? item.publishedAt.toISOString().slice(0, 10) : "date unknown";
                return [
                  '<li style="margin-bottom:12px;">',
                  safeUrl
                    ? `<a href="${escapeHtml(safeUrl)}" style="color:#0f172a;font-weight:600;text-decoration:none;">${escapeHtml(item.title)}</a>`
                    : `<strong>${escapeHtml(item.title)}</strong>`,
                  item.summary
                    ? `<div style="font-size:13px;color:#334155;margin-top:3px;">${escapeHtml(item.summary.replace(/\s+/g, " ").trim().slice(0, 220))}</div>`
                    : "",
                  `<div style="font-size:12px;color:#64748b;margin-top:2px;">${escapeHtml(item.source)} · ${escapeHtml(datePart)}</div>`,
                  "</li>",
                ].join("");
              })
              .join("");
            return `<h2 style="margin:18px 0 8px;font-size:15px;color:#1e293b;border-bottom:1px solid #f1f5f9;padding-bottom:4px;">${escapeHtml(cat)}</h2><ul style="margin:0;padding-left:18px;">${lis}</ul>`;
          })
          .join("");

  const watchersHtml =
    options.watcherMatchCounts.length > 0
      ? `<h2 style="margin:20px 0 8px;font-size:15px;color:#1e293b;">Topic Watcher Activity</h2><ul style="margin:0;padding-left:18px;color:#334155;font-size:13px;">${options.watcherMatchCounts
          .map((w) => `<li>${escapeHtml(w.watcherName)}: ${w.count} match(es)</li>`)
          .join("")}</ul>`
      : "";

  return {
    subject,
    text: textLines.join("\n"),
    html: wrapHtmlLayout(
      `Weekly Intelligence Digest · ${options.weekLabel}`,
      `${options.stories.length} key highlights across ${options.totalCollectedCount} stored stories`,
      `${storiesHtml}${watchersHtml}`,
      "Weekly PIOS summary. Manage email preferences anytime in PIOS."
    ),
  };
}

export function renderBreakingAlertEmail(options: {
  title: string;
  source: string;
  url: string;
  summary?: string | null;
  reason: string;
}): RenderedEmail {
  const safeUrl = safeHttpUrl(options.url);
  const subject = `PIOS Breaking Alert: ${options.title.slice(0, 90)}`;
  const text = [
    "Personal Intelligence OS — Breaking Intelligence Alert",
    "",
    options.title,
    `Source: ${options.source}`,
    `Significance: ${options.reason}`,
    options.summary ? `\nSummary: ${options.summary.slice(0, 500)}` : "",
    safeUrl ? `\nLink: ${safeUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const bodyHtml = [
    `<p style="margin:0 0 10px;font-size:16px;font-weight:600;">${escapeHtml(options.title)}</p>`,
    `<p style="margin:0 0 8px;color:#475569;font-size:13px;"><strong>Source:</strong> ${escapeHtml(options.source)} · <strong>Trigger:</strong> ${escapeHtml(options.reason)}</p>`,
    options.summary
      ? `<p style="margin:0 0 14px;color:#334155;">${escapeHtml(options.summary.slice(0, 600))}</p>`
      : "",
    safeUrl
      ? `<p style="margin:0;"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;padding:8px 14px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:6px;font-size:13px;">Read Original Source</a></p>`
      : "",
  ].join("");

  return {
    subject,
    text,
    html: wrapHtmlLayout(
      "Breaking Intelligence Alert",
      options.source,
      bodyHtml,
      "Triggered by high-priority stored feed matching."
    ),
  };
}

export function renderWatcherSummaryEmail(options: {
  periodLabel: string;
  matches: Array<{
    watcherName: string;
    title: string;
    source: string;
    url: string;
    matchedKeywords: string[];
  }>;
}): RenderedEmail {
  const subject = `PIOS Topic Watcher Summary — ${options.periodLabel}`;
  const text = [
    `Personal Intelligence OS — Topic Watcher Summary (${options.periodLabel})`,
    "",
    ...options.matches.map((m, i) => {
      const safeUrl = safeHttpUrl(m.url);
      return `${i + 1}. [${m.watcherName}] ${m.title}\n   Source: ${m.source} | Keywords: ${m.matchedKeywords.join(", ")}${safeUrl ? `\n   Link: ${safeUrl}` : ""}`;
    }),
  ].join("\n");

  const listHtml = options.matches
    .map((m) => {
      const safeUrl = safeHttpUrl(m.url);
      return `<li style="margin-bottom:12px;"><strong>[${escapeHtml(m.watcherName)}]</strong> ${
        safeUrl
          ? `<a href="${escapeHtml(safeUrl)}" style="color:#0f172a;">${escapeHtml(m.title)}</a>`
          : escapeHtml(m.title)
      }<div style="font-size:12px;color:#64748b;">${escapeHtml(m.source)} · Matched: ${escapeHtml(m.matchedKeywords.join(", "))}</div></li>`;
    })
    .join("");

  return {
    subject,
    text,
    html: wrapHtmlLayout(
      `Topic Watcher Summary · ${options.periodLabel}`,
      `${options.matches.length} monitored match(es)`,
      `<ul style="margin:0;padding-left:18px;">${listHtml}</ul>`,
      "Delivered from your active PIOS topic watches."
    ),
  };
}

export function renderUrgentAlertEmail(options: {
  title: string;
  message: string;
  dueAtIso?: string | null;
}): RenderedEmail {
  const subject = `PIOS Urgent Alert: ${options.title.slice(0, 90)}`;
  const text = [
    "Personal Intelligence OS — Urgent Action Alert",
    "",
    options.title,
    options.dueAtIso ? `Due: ${options.dueAtIso}` : "",
    "",
    options.message,
  ]
    .filter(Boolean)
    .join("\n");

  const bodyHtml = [
    `<p style="margin:0 0 10px;font-weight:600;font-size:16px;">${escapeHtml(options.title)}</p>`,
    options.dueAtIso
      ? `<p style="margin:0 0 10px;font-size:13px;color:#b91c1c;"><strong>Due:</strong> ${escapeHtml(options.dueAtIso)}</p>`
      : "",
    `<p style="margin:0;color:#334155;">${escapeHtml(options.message).replaceAll("\n", "<br>")}</p>`,
  ].join("");

  return {
    subject,
    text,
    html: wrapHtmlLayout(
      "Urgent Action Alert",
      "Time-sensitive PIOS notification",
      bodyHtml,
      "Manage reminders and urgent alerts in Telegram."
    ),
  };
}

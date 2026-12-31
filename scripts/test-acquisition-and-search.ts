import assert from "node:assert/strict";
import { PgDialect } from "drizzle-orm/pg-core";
import { eq } from "drizzle-orm";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-acquisition-and-search");

const [
  { buildStoredNewsWhereClause, inferStoryCategory, rankAndFilterNewsMatches },
  { newsItems, newsSources },
  {
    ArxivLiveSearchProvider,
    CrossrefLiveSearchProvider,
    UnconfiguredWebSearchProvider,
    parseArxivAtomXml,
    parseCrossrefJson,
  },
  {
    NIGERIAN_SOURCE_DIAGNOSTICS,
    assessDiscoveredSource,
    canTransitionSourceReviewStatus,
  },
  { parseHtmlIndex },
  { acquireIntelligence },
] = await Promise.all([
  import("../src/intelligence/interaction/stored-news-search.js"),
  import("../src/db/schema.js"),
  import("../src/intelligence/acquisition/live-search-provider.js"),
  import("../src/intelligence/acquisition/source-lifecycle.js"),
  import("../src/news/parse-html-index.js"),
  import("../src/intelligence/acquisition/acquisition-router.js"),
]);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

await test("adversarial SQL stored-news query compiles parameterized SQL and escapes LIKE wildcards", () => {
  const dialect = new PgDialect();
  const since = new Date("2026-12-20T00:00:00Z");
  const until = new Date("2026-12-26T23:59:59Z");

  // Attempt SQL injection + wildcard abuse in topic
  const { whereClause, prefilterTerms } = buildStoredNewsWhereClause({
    since,
    until,
    topic: `100%_test'; DROP TABLE news_items;--`,
  });
  assert.ok(prefilterTerms.length > 0);
  const compiled = dialect.sqlToQuery(
    whereClause ?? eq(newsSources.enabled, true)
  );
  assert.ok(!compiled.sql.includes("DROP TABLE"), "Untrusted topic must remain parameterized");
  assert.ok(compiled.params.some((p) => typeof p === "string" && p.includes("\\%") && p.includes("\\_")));
});

await test("adversarial ranking rejects stopwords-only, enforces Nigeria anchor, and enforces whole-word AI matching", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  const fixtures = [
    {
      id: "1",
      title: "NASA Curiosity detects gas clouds on Mars",
      summary: "The rover team said the measurements show seasonal carbon dioxide.",
      url: "https://nasa.gov/curiosity",
      source: "NASA",
      trustTier: 1,
      publishedAt: now,
      firstSeenAt: now,
    },
    {
      id: "2",
      title: "FMCIDE launches national AI computing fellowship in Abuja",
      summary: "Nigerian digital innovation initiative backed by NITDA.",
      url: "https://fmcide.gov.ng/ai-fellowship",
      source: "FMCIDE Nigeria",
      trustTier: 1,
      publishedAt: now,
      firstSeenAt: now,
    },
    {
      id: "3",
      title: "OpenAI expands enterprise agent safety evaluations",
      summary: "Benchmark updates for autonomous software agents.",
      url: "https://openai.com/news/agents",
      source: "OpenAI news",
      trustTier: 1,
      publishedAt: now,
      firstSeenAt: now,
    },
  ];

  // Stopwords-only returns empty
  assert.deepEqual(
    rankAndFilterNewsMatches(fixtures, { topic: "what is the latest news today" }),
    []
  );

  // "AI" must NOT match "said" or "gas clouds" in NASA Curiosity story
  const aiMatches = rankAndFilterNewsMatches(fixtures, { category: "AI", topic: "AI" });
  assert.ok(aiMatches.every((m) => m.id !== "1"));
  assert.ok(aiMatches.some((m) => m.id === "2") && aiMatches.some((m) => m.id === "3"));

  // "Nigeria" must exclude non-Nigerian stories strictly
  const nigeriaMatches = rankAndFilterNewsMatches(fixtures, { category: "Nigeria", topic: "Nigeria AI" });
  assert.deepEqual(nigeriaMatches.map((m) => m.id), ["2"]);

  assert.equal(inferStoryCategory(fixtures[1]!), "Nigeria");
  assert.equal(inferStoryCategory(fixtures[0]!), "Science");
});

await test("specific multiword topics reject one-token false positives while explicit topic unions remain inclusive", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  const smallModelFixtures = [
    {
      id: "relevant",
      title: "Small language models improve edge-device summarization",
      summary: "A benchmark compares small language models for on-device tasks.",
      url: "https://example.com/small-language-models",
      source: "Research blog",
      trustTier: 1,
      publishedAt: now,
      firstSeenAt: now,
    },
    {
      id: "small-only",
      title: "How a small wealth firm puts ChatGPT to work",
      summary: "A small company automates paperwork with ChatGPT.",
      url: "https://example.com/small-wealth-firm",
      source: "OpenAI news",
      trustTier: 1,
      publishedAt: now,
      firstSeenAt: now,
    },
    {
      id: "language-only",
      title: "Announcing TypeScript 7.1",
      summary: "Today we are releasing a language that builds on JavaScript.",
      url: "https://example.com/typescript",
      source: "TypeScript blog",
      trustTier: 1,
      publishedAt: now,
      firstSeenAt: now,
    },
    {
      id: "models-only",
      title: "From better models to faster inference with Etched",
      summary: "OpenAI models sped up inference on specialized chips.",
      url: "https://example.com/etched",
      source: "OpenAI news",
      trustTier: 1,
      publishedAt: now,
      firstSeenAt: now,
    },
  ];

  const smallModelMatches = rankAndFilterNewsMatches(smallModelFixtures, {
    topic: "small language models",
  });
  assert.deepEqual(smallModelMatches.map((item) => item.id), ["relevant"]);

  const unionMatches = rankAndFilterNewsMatches(
    smallModelFixtures.concat([
      {
        id: "technology-only",
        title: "TypeScript tooling update",
        summary: "A technology update for software developers.",
        url: "https://example.com/tech-update",
        source: "Technology blog",
        trustTier: 1,
        publishedAt: now,
        firstSeenAt: now,
      },
    ]),
    { topic: "AI and technology" }
  );
  assert.ok(unionMatches.some((item) => item.id === "technology-only"));
});

await test("stored-news time windows do not admit old published stories merely re-seen during the window", () => {
  const dialect = new PgDialect();
  const { whereClause } = buildStoredNewsWhereClause({
    since: new Date("2026-12-26T00:00:00Z"),
    until: new Date("2026-12-26T23:59:59Z"),
    topic: "AI",
  });
  const compiled = dialect.sqlToQuery(whereClause ?? eq(newsSources.enabled, true));
  assert.match(compiled.sql, /published_at"\s+is null/i);
  assert.match(compiled.sql, /first_seen_at"\s*>=/i);
  assert.match(compiled.sql, /published_at"\s*>=/i);
});

await test("LiveSearchProvider parses arXiv Atom & Crossref JSON cleanly and unconfigured web search fails closed", async () => {
  const arxivXml = `<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <id>https://arxiv.org/abs/2612.00001v1</id>
        <published>2026-12-20T00:00:00Z</published>
        <title>Fault-Tolerant Quantum Machine Learning Circuits</title>
        <summary>We analyze error-corrected variational quantum kernels.</summary>
      </entry>
    </feed>`;
  const arxivResults = parseArxivAtomXml(arxivXml, "2026-12-26T10:00:00Z", 5);
  assert.equal(arxivResults.length, 1);
  assert.equal(arxivResults[0]?.publisher, "arXiv");
  assert.equal(arxivResults[0]?.retrievalStatus, "discovered");
  assert.equal(arxivResults[0]?.retrievalMethod, "live_api_arxiv");

  const crossrefJson = JSON.stringify({
    message: {
      items: [
        {
          title: ["Scalable Post-Quantum Cryptography"],
          DOI: "10.1000/test-doi",
          "container-title": ["IEEE Transactions on Security"],
          created: { "date-time": "2026-12-15T12:00:00Z" },
        },
      ],
    },
  });
  const crResults = parseCrossrefJson(crossrefJson, "2026-12-26T10:00:00Z", 5);
  assert.equal(crResults.length, 1);
  assert.equal(crResults[0]?.url, "https://doi.org/10.1000/test-doi");
  assert.equal(crResults[0]?.publisher, "IEEE Transactions on Security");

  const unconfigured = new UnconfiguredWebSearchProvider();
  assert.equal(unconfigured.isConfigured(), false);
  const webRes = await unconfigured.search();
  assert.equal(webRes.available, false);
  assert.deepEqual(webRes.results, []);
  assert.match(webRes.error ?? "", /not configured/i);

  // Verify AcquisitionRouter isolates stored vs live discovery cleanly
  const report = await acquireIntelligence(
    {
      query: "quantum",
      since: new Date("2026-12-20T00:00:00Z"),
      until: new Date("2026-12-26T12:00:00Z"),
      includeLiveAcademic: true,
      includeLiveWeb: true,
    },
    {
      searchStored: async () => [],
      academicProvider: new ArxivLiveSearchProvider({
        resolveHost: async () => [{ address: "151.101.3.42", family: 4 }],
        fetcher: (async () =>
          new Response(arxivXml, {
            status: 200,
            headers: { "content-type": "application/atom+xml" },
          })) as unknown as typeof import("undici").fetch,
      }),
      webProvider: new UnconfiguredWebSearchProvider(),
    }
  );
  assert.equal(report.evidenceBasis, "stored_plus_live_academic");
  assert.equal(report.liveAcademic?.results.length, 1);
  assert.equal(report.liveWeb?.available, false);
});

await test("static HTML index parser restricts to same origin, extracts datetime, filters short captions, and rejects javascript: links", () => {
  const html = `
    <main>
      <article>
        <div class="card">
          <p class="caption">Policy</p>
          <h2><a href="/media/news/digital-policy-2026">NITDA Launches Digital Policy Framework 2026</a></h2>
          <p>Official roadmap published for national digital infrastructure.</p>
          <p><time datetime="2026-12-23">23 December 2026</time></p>
        </div>
      </article>
      <article>
        <a href="javascript:alert(1)">Malicious Javascript Link Should Be Ignored</a>
      </article>
      <article>
        <a href="https://evil.example.org/phish">Cross Origin Link Should Be Ignored</a>
      </article>
    </main>`;
  const items = parseHtmlIndex(html, "https://nitda.gov.ng/media/news");
  assert.equal(items.length, 1);
  assert.equal(items[0]?.url, "https://nitda.gov.ng/media/news/digital-policy-2026");
  assert.match(items[0]?.summary ?? "", /Official roadmap/);
  assert.equal(items[0]?.publishedAt?.toISOString().slice(0, 10), "2026-12-23");
});

await test("source lifecycle enforces valid DISCOVERED -> ASSESSED -> APPROVED -> MONITORED -> SUSPENDED transitions & blocks SSRF URLs", async () => {
  assert.equal(canTransitionSourceReviewStatus("DISCOVERED", "ASSESSED"), true);
  assert.equal(canTransitionSourceReviewStatus("DISCOVERED", "MONITORED"), false);
  assert.equal(canTransitionSourceReviewStatus("ASSESSED", "APPROVED"), true);
  assert.equal(canTransitionSourceReviewStatus("APPROVED", "MONITORED"), true);
  assert.equal(canTransitionSourceReviewStatus("MONITORED", "SUSPENDED"), true);

  const ssrfProbe = await assessDiscoveredSource("http://127.0.0.1/admin");
  assert.equal(ssrfProbe.validUrl, false);
  assert.equal(ssrfProbe.detectedMethod, "blocked_or_unavailable");

  // Nigerian diagnostics catalog exists and documents NITDA honestly without disabling it
  assert.ok(NIGERIAN_SOURCE_DIAGNOSTICS.some((s) => s.name === "FMCIDE Nigeria" && s.status === "active_rss"));
  assert.ok(NIGERIAN_SOURCE_DIAGNOSTICS.some((s) => s.name === "TechCabal" && s.status === "active_rss"));
  assert.ok(NIGERIAN_SOURCE_DIAGNOSTICS.some((s) => s.name === "NITDA" && s.status === "rss_redirect_html_broken"));

  // Check Crossref provider constructs safely too
  const cr = new CrossrefLiveSearchProvider();
  assert.equal(cr.isConfigured(), true);
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} intelligence acquisition & adversarial search tests passed (0 outbound HTTP requests)`);

import assert from "node:assert/strict";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-email-intelligence");
process.env.RESEND_API_KEY = "re_test_offline_placeholder_only";
process.env.RESEND_FROM = "onboarding@resend.dev";
process.env.RESEND_TO = "owner@example.com";

const [
  { sendResendEmail, ResendError },
  {
    renderBreakingAlertEmail,
    renderDailyBriefEmail,
    renderTestEmail,
    renderUrgentAlertEmail,
    renderWatcherSummaryEmail,
    renderWeeklyDigestEmail,
  },
  { defaultEmailPreferences, sendTrackedEmail },
  { nextWeeklyInstant },
] = await Promise.all([
  import("../src/email/resend-client.js"),
  import("../src/email/email-templates.js"),
  import("../src/email/email-service.js"),
  import("../src/scheduler/clock.js"),
]);

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

await test("sendResendEmail sends HTML + text with idempotency header and captures providerMessageId", async () => {
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const result = await sendResendEmail({
    apiKey: "re_test_key",
    from: "onboarding@resend.dev",
    to: "owner@example.com",
    subject: "PIOS Test",
    text: "Plain text body",
    html: "<p>HTML body</p>",
    idempotencyKey: "test-key-001",
    fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: "msg_12345" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });

  assert.equal(result.providerMessageId, "msg_12345");
  assert.equal(result.httpStatus, 200);
  assert.equal(result.attempts, 1);
  assert.equal(capturedHeaders["idempotency-key"], "test-key-001");
  assert.equal(capturedBody.html, "<p>HTML body</p>");
  assert.equal(capturedBody.text, "Plain text body");
});

await test("sendResendEmail fails fast on HTTP 403 without retrying", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      sendResendEmail({
        apiKey: "re_test_key",
        from: "onboarding@resend.dev",
        to: "owner@example.com",
        subject: "Forbidden test",
        text: "Body",
        idempotencyKey: "test-key-403",
        maxRetries: 2,
        retryDelayMs: 10,
        fetchFn: (async () => {
          calls += 1;
          return new Response(JSON.stringify({ message: "Domain not verified" }), { status: 403 });
        }) as typeof fetch,
      }),
    (err: unknown) => {
      assert.ok(err instanceof ResendError);
      assert.equal(err.httpStatus, 403);
      assert.equal(err.retryable, false);
      return true;
    }
  );
  assert.equal(calls, 1);
});

await test("sendResendEmail retries transient HTTP 503 and succeeds on attempt 2", async () => {
  let calls = 0;
  const result = await sendResendEmail({
    apiKey: "re_test_key",
    from: "onboarding@resend.dev",
    to: "owner@example.com",
    subject: "Retry test",
    text: "Body",
    idempotencyKey: "test-key-503",
    maxRetries: 2,
    retryDelayMs: 10,
    fetchFn: (async () => {
      calls += 1;
      if (calls === 1) return new Response("upstream unavailable", { status: 503 });
      return new Response(JSON.stringify({ id: "msg_retry_ok" }), { status: 200 });
    }) as typeof fetch,
  });

  assert.equal(calls, 2);
  assert.equal(result.attempts, 2);
  assert.equal(result.providerMessageId, "msg_retry_ok");
});

await test("email templates escape untrusted HTML and block javascript: links", () => {
  const rendered = renderBreakingAlertEmail({
    title: '<script>alert("xss")</script> Nigeria ICT Notice',
    source: 'NITDA <b>Feed</b>',
    url: "javascript:alert(1)",
    summary: '<img src=x onerror=alert(1)> Official summary',
    reason: "High significance",
  });
  assert.ok(!rendered.html.includes("<script>"));
  assert.ok(!rendered.html.includes("javascript:alert(1)"));
  assert.ok(rendered.html.includes("&lt;script&gt;"));

  const brief = renderDailyBriefEmail({
    dateKey: "2026-12-26",
    plainText: "Daily Brief",
    items: [
      {
        position: 1,
        newsItemId: "id-1",
        title: "NITDA Digital Blueprint",
        source: "NITDA",
        url: "https://example.org/story",
        publishedAt: new Date("2026-12-26T07:00:00Z"),
        why: null,
        category: "Nigeria",
        line: "Digital policy roadmap published.",
        summary: "Full details",
        trustTier: 1,
      },
    ],
  });
  assert.ok(brief.html.includes("https://example.org/story"));
  assert.ok(brief.text.includes("NITDA"));

  const weekly = renderWeeklyDigestEmail({
    weekLabel: "2026-12-19 to 2026-12-26",
    stories: [
      {
        title: "AI Infrastructure Expansion",
        source: "The Verge",
        url: "https://example.org/ai",
        category: "AI",
        publishedAt: new Date("2026-12-25T10:00:00Z"),
        summary: "Summary text",
      },
    ],
    watcherMatchCounts: [{ watcherName: "Nigeria AI", count: 3 }],
    totalCollectedCount: 42,
  });
  assert.ok(weekly.html.includes("Nigeria AI: 3 match(es)"));
  assert.ok(weekly.text.includes("42"));

  const watcher = renderWatcherSummaryEmail({
    periodLabel: "2026-12-26",
    matches: [
      {
        watcherName: "AI Safety",
        title: "Benchmark release",
        source: "MIT Tech Review",
        url: "https://example.org/bench",
        matchedKeywords: ["benchmark", "safety"],
      },
    ],
  });
  assert.ok(watcher.text.includes("AI Safety"));

  const urgent = renderUrgentAlertEmail({
    title: "Scholarship deadline tomorrow",
    message: "Submit verification before 17:00 WAT.",
    dueAtIso: "2026-12-27T16:00:00Z",
  });
  assert.ok(urgent.html.includes("Scholarship deadline tomorrow"));

  const testMail = renderTestEmail("2026-12-26T10:00:00.000Z", "Africa/Lagos");
  assert.ok(testMail.text.includes("Africa/Lagos"));
});

await test("sendTrackedEmail honors category preferences and handles provider acceptance vs failure", async () => {
  const disabledPrefs = { ...defaultEmailPreferences(), weeklyDigestEnabled: false };
  const skipped = await sendTrackedEmail(
    {
      category: "weekly_digest",
      subject: "Skipped",
      text: "Skipped",
      idempotencyKey: "pref-skip-1",
    },
    { preferences: disabledPrefs, persistToDb: false }
  );
  assert.equal(skipped.status, "skipped");

  const accepted = await sendTrackedEmail(
    {
      category: "test",
      subject: "Accepted",
      text: "Hello",
      html: "<p>Hello</p>",
      idempotencyKey: "pref-ok-1",
    },
    {
      persistToDb: false,
      sendFn: async () => ({ providerMessageId: "re_ok_999", httpStatus: 200, attempts: 1 }),
    }
  );
  assert.equal(accepted.status, "accepted");
  assert.equal(accepted.providerMessageId, "re_ok_999");

  const failed = await sendTrackedEmail(
    {
      category: "urgent_alert",
      subject: "Failed",
      text: "Hello",
      idempotencyKey: "pref-fail-1",
    },
    {
      persistToDb: false,
      sendFn: async () => {
        throw new ResendError("HTTP 422: Invalid recipient", 422, false, 1);
      },
    }
  );
  assert.equal(failed.status, "failed");
  assert.equal(failed.httpStatus, 422);
});

await test("nextWeeklyInstant computes upcoming Sunday 18:00 Africa/Lagos cleanly", () => {
  // 2026-12-26 is a Saturday; next Sunday (day 0) at 18:00 WAT (UTC+1) = 2026-12-27T17:00:00Z
  const next = nextWeeklyInstant(0, "18:00", "Africa/Lagos", new Date("2026-12-26T10:00:00Z"));
  assert.equal(next.toISOString(), "2026-12-27T17:00:00.000Z");
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} email intelligence tests passed (0 outbound HTTP requests)`);

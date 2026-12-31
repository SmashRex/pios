import assert from "node:assert/strict";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-intent-and-time-window");

const [
  { resolveIntentDeterministic },
  { resolveTimeWindow },
  { resolvePlaybookForIntent },
] = await Promise.all([
  import("../src/intelligence/interaction/intent-resolver.js"),
  import("../src/intelligence/interaction/time-window.js"),
  import("../src/intelligence/playbooks/resolver.js"),
]);

const fixedNow = new Date("2026-10-14T10:00:00.000Z"); // Wednesday 11:00 Africa/Lagos (UTC+1)
let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

test("today resolves to 24 hours in Africa/Lagos", () => {
  const win = resolveTimeWindow("What's the news today?", fixedNow, "Africa/Lagos");
  assert.ok(win);
  assert.equal(win.hours, 24);
  assert.equal(win.ambiguous, false);
});

test("this week resolves to 7 days (168h)", () => {
  const win = resolveTimeWindow("Show me AI developments this week", fixedNow, "Africa/Lagos");
  assert.ok(win);
  assert.equal(win.hours, 168);
  assert.equal(win.ambiguous, false);
});

test("yesterday uses owner local timezone midnight bounds", () => {
  const win = resolveTimeWindow("news from yesterday", fixedNow, "Africa/Lagos");
  assert.ok(win);
  assert.equal(win.ambiguous, false);
  // 2026-10-13 00:00 Africa/Lagos (UTC+1) == 2026-10-12T23:00:00Z
  assert.equal(win.since.toISOString(), "2026-10-12T23:00:00.000Z");
  assert.equal(win.until.toISOString(), "2026-10-13T23:00:00.000Z");
});

test("last three days resolves to 72 hours", () => {
  const win = resolveTimeWindow("the last three days", fixedNow, "Africa/Lagos");
  assert.ok(win);
  assert.equal(win.hours, 72);
});

test("since Monday resolves to local Monday midnight in Africa/Lagos", () => {
  const win = resolveTimeWindow("news since Monday", fixedNow, "Africa/Lagos");
  assert.ok(win);
  // 2026-10-12 00:00 Africa/Lagos == 2026-10-11T23:00:00Z
  assert.equal(win.since.toISOString(), "2026-10-11T23:00:00.000Z");
});

test("ambiguous time phrase requests clarification", () => {
  const win = resolveTimeWindow("news recently", fixedNow, "Africa/Lagos");
  assert.ok(win);
  assert.equal(win.ambiguous, true);
  assert.ok(win.clarification);
});

test("intent: What's the news today?", () => {
  const res = resolveIntentDeterministic("What's the news today?", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "GET_GENERAL_NEWS_BRIEF");
  assert.equal(res.timeWindow?.hours, 24);
  const pb = resolvePlaybookForIntent(res.intent, res.recommendedPlaybookId);
  assert.equal(pb.executable, true);
  assert.equal(pb.playbook?.id, "news-intelligence");
});

test("intent: Give me today's technology news.", () => {
  const res = resolveIntentDeterministic("Give me today's technology news.", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "GET_CATEGORY_NEWS");
  assert.equal(res.category, "Tech");
  assert.equal(res.timeWindow?.hours, 24);
});

test("intent: Show me AI developments this week.", () => {
  const res = resolveIntentDeterministic("Show me AI developments this week.", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "GET_CATEGORY_NEWS");
  assert.equal(res.category, "AI");
  assert.equal(res.timeWindow?.hours, 168);
});

test("intent: Tell me more about number 2.", () => {
  const res = resolveIntentDeterministic("Tell me more about number 2.", {
    hasRecentBrief: true,
    now: fixedNow,
  });
  assert.ok(res);
  assert.equal(res.intent, "EXPLAIN_STORY");
  assert.equal(res.storyReference?.itemNumber, 2);
});

test("intent: Give me the link to the second story.", () => {
  const res = resolveIntentDeterministic("Give me the link to the second story.", {
    hasRecentBrief: true,
    now: fixedNow,
  });
  assert.ok(res);
  assert.equal(res.intent, "GET_STORY_LINK");
  assert.equal(res.storyReference?.itemNumber, 2);
});

test("intent: talk more on this (active story follow-up)", () => {
  const res = resolveIntentDeterministic("talk more on this", {
    hasActiveStory: true,
    hasRecentBrief: true,
    now: fixedNow,
  });
  assert.ok(res);
  assert.equal(res.intent, "CONTINUE_STORY_DISCUSSION");
  assert.equal(res.storyReference?.refersToPrevious, true);
});

test("intent: What topics am I monitoring?", () => {
  const res = resolveIntentDeterministic("What topics am I monitoring?", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "LIST_TOPIC_WATCHES");
  const pb = resolvePlaybookForIntent(res.intent, res.recommendedPlaybookId);
  assert.equal(pb.executable, true);
  assert.equal(pb.playbook?.id, "topic-monitoring");
});

test("intent: Monitor quantum machine learning.", () => {
  const res = resolveIntentDeterministic("Monitor quantum machine learning.", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "CREATE_TOPIC_WATCH");
  assert.ok(res.watchName);
  assert.ok(res.watchKeywords && res.watchKeywords.length > 0);
});

test("intent: Find my project proposal.", () => {
  const res = resolveIntentDeterministic("Find my project proposal.", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "SEARCH_DOCUMENTS");
  assert.equal(res.documentReference?.query, "project proposal");
});

test("intent: Delete the old document. (asks clarification)", () => {
  const res = resolveIntentDeterministic("Delete the old document.", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "DELETE_DOCUMENT");
  assert.equal(res.needsClarification, true);
  assert.ok(res.clarificationQuestion);
});

test("intent: Find scholarships for postgraduate study. (planned rejected)", () => {
  const res = resolveIntentDeterministic("Find scholarships for postgraduate study.", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "GET_SCHOLARSHIP_INFORMATION");
  const pb = resolvePlaybookForIntent(res.intent, res.recommendedPlaybookId);
  assert.equal(pb.executable, false);
  assert.equal(pb.status, "planned");
  assert.equal(pb.playbook?.id, "scholarship-intelligence");
});

test("intent: Explain quantum machine learning. (planned playbook)", () => {
  const res = resolveIntentDeterministic("Explain quantum machine learning.", { now: fixedNow });
  assert.ok(res);
  assert.equal(res.intent, "GET_QUANTUM_INFORMATION");
  const pb = resolvePlaybookForIntent(res.intent, res.recommendedPlaybookId);
  assert.equal(pb.executable, false);
  assert.equal(pb.status, "planned");
  assert.equal(pb.playbook?.id, "quantum-intelligence");
});

test("intent: Set a reminder for tomorrow resolves CREATE_REMINDER; Google Calendar remains UNSUPPORTED_CAPABILITY", () => {
  const reminder = resolveIntentDeterministic("Set a reminder for tomorrow at 9am", { now: fixedNow });
  assert.ok(reminder);
  assert.equal(reminder.intent, "CREATE_REMINDER");

  const cal = resolveIntentDeterministic("Check my Google Calendar for tomorrow", { now: fixedNow });
  assert.ok(cal);
  assert.equal(cal.intent, "UNSUPPORTED_CAPABILITY");
});

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`\n${passed} intent & time-window tests passed (0 outbound HTTP requests)`);

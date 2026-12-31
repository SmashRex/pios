import assert from "node:assert/strict";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-topic-matching");

const { findMatchingKeywords, normalizeKeywords } = await import("../src/news/topic-matching.js");

assert.deepEqual(normalizeKeywords([" AI ", "ai", "machine learning"]), ["ai", "machine learning"]);
assert.deepEqual(
  findMatchingKeywords(
    "New AI policy announced",
    "The update changes machine learning safety guidance.",
    ["ai", "machine learning", "quantum"]
  ),
  ["ai", "machine learning"]
);
assert.deepEqual(findMatchingKeywords("Daily technology news", null, ["quantum"]), []);
assert.throws(() => normalizeKeywords([]), /between 1 and 10/);
assert.throws(() => normalizeKeywords(["x"]), /between 2 and 80/);

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log("PASS normalized keyword watchers match stored titles/summaries only (0 outbound HTTP requests)");

import assert from "node:assert/strict";
import { findMatchingKeywords, normalizeKeywords } from "../src/news/topic-matching.js";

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

console.log("PASS normalized keyword watchers match stored titles/summaries only");

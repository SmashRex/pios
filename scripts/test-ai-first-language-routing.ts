import assert from "node:assert/strict";

import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-ai-first-language-routing");

const { interpretationToResolvedIntent } = await import("../src/ai/language-understanding.js");

function interpretation(intent: string, topic: string) {
  return {
    originalText: "test",
    interpretedText: topic,
    normalizedText: topic,
    intent: intent as any,
    entities: {},
    parameters: { topic },
    contextReferences: [],
    communicativePurpose: "ask_question" as const,
    tone: "casual" as const,
    languageStyle: "mixed" as const,
    ambiguities: [],
    confidence: 0.95,
    requiresClarification: false,
    suggestedCapability: null,
    suggestedPlaybook: intent === "GET_AI_INFORMATION" ? "ai-intelligence" : "nigeria-intelligence",
    reasoningSummary: "test",
  };
}

const aiNews = interpretationToResolvedIntent(interpretation("GET_AI_INFORMATION", "AI"), "test");
assert.equal(aiNews.intent, "GET_TOPIC_NEWS");
assert.equal(aiNews.topic, "AI");
assert.equal(aiNews.recommendedPlaybookId, "news-intelligence");

const quantumNews = interpretationToResolvedIntent(interpretation("GET_QUANTUM_INFORMATION", "quantum computing"), "test");
assert.equal(quantumNews.intent, "GET_TOPIC_NEWS");
assert.equal(quantumNews.recommendedPlaybookId, "news-intelligence");

const nigeriaNews = interpretationToResolvedIntent({
  ...interpretation("GET_NIGERIA_TECH_INFORMATION", "Nigeria technology"),
  parameters: { topic: "NITDA", category: "Nigeria" },
}, "test");
assert.equal(nigeriaNews.intent, "GET_CATEGORY_NEWS");
assert.equal(nigeriaNews.recommendedPlaybookId, "news-intelligence");

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log("PASS AI-first backend remaps news intents to active news-intelligence (0 outbound HTTP requests)");

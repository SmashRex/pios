import assert from "node:assert/strict";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-ai-task-routing");

const { getModelsToTry } = await import("../src/ai/available-gemini-models.js");

const classification = getModelsToTry("routine", "classification").map((model) => model.id);
assert.deepEqual(classification, ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]);

const brief = getModelsToTry("heavy", "brief_selection").map((model) => model.id);
assert.equal(brief[0], "gemini-3.8-flash");
assert.ok(brief.includes("gemini-3.5-flash-lite"));

const documentRoutine = getModelsToTry("routine", "document_analysis");
assert.deepEqual(documentRoutine, []);
const documentHeavy = getModelsToTry("heavy", "document_analysis").map((model) => model.id);
assert.deepEqual(documentHeavy, ["gemini-3.8-flash", "gemini-3.6-flash"]);

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log("PASS task-specific Gemini model routing and strict heavy-task policy (0 outbound HTTP requests)");

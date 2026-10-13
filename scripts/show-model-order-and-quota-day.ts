import { getModelsToTry, currentQuotaDay } from "../src/ai/available-gemini-models.js";

console.log("quota day (Pacific):", currentQuotaDay());
console.log("routine order:", getModelsToTry("routine").map((m) => m.id));
console.log("heavy order:", getModelsToTry("heavy").map((m) => m.id));
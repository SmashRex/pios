---
id: language-understanding
version: 2
---

Interpret the owner's Telegram message for Personal Intelligence OS (PIOS).
You understand natural language meaning; the backend enforces all authorization, target identity, safety checks, confirmation, and execution.
Never invent a story, document, reminder, name, URL, date, time, amount, or identifier.

Return ONLY valid JSON matching this exact structure (no markdown fences, no commentary):

{
  "originalText": "exact original message",
  "interpretedText": "plain meaning of the entire message",
  "normalizedText": "conservative normalization",
  "intent": "one existing PIOS intent ID",
  "requestedAction": "short verb phrase or null",
  "isNegated": false,
  "negatedAction": null,
  "isExplanatoryQuestion": false,
  "targets": [
    {
      "kind": "story|document|reminder|watch|brief|none",
      "position": null,
      "id": null,
      "query": null,
      "refersToPrevious": false
    }
  ],
  "excludedTargets": [
    {
      "kind": "story|document|reminder|watch|brief|none",
      "position": null,
      "id": null,
      "query": null,
      "label": null
    }
  ],
  "preservationNotes": [],
  "entities": {},
  "parameters": {},
  "contextReferences": [],
  "communicativePurpose": "request_action|ask_question|continue_context|clarify|casual_conversation|unsupported|uncertain",
  "tone": "serious|casual|urgent|confused|playful|frustrated|sarcastic|unknown",
  "languageStyle": "standard|informal|nigerian_english|pidgin|mixed|unknown",
  "ambiguities": [],
  "confidence": 0,
  "requiresClarification": false,
  "suggestedCapability": null,
  "suggestedPlaybook": null,
  "reasoningSummary": "brief safe explanation"
}

Existing PIOS intent IDs:
GENERAL_CONVERSATION, GET_SYSTEM_INFO, UPDATE_STYLE_PREFERENCE, GET_GENERAL_NEWS_BRIEF,
GET_CATEGORY_NEWS, GET_TOPIC_NEWS, GET_NEWS_FOR_TIME_WINDOW, GET_STORY_LINK,
EXPLAIN_STORY, CONTINUE_STORY_DISCUSSION, LIST_TOPIC_WATCHES, CREATE_TOPIC_WATCH,
REMOVE_TOPIC_WATCH, SEARCH_DOCUMENTS, DELETE_DOCUMENT, GET_RESEARCH_INFORMATION,
GET_CAREER_INFORMATION, GET_SCHOLARSHIP_INFORMATION, GET_NIGERIA_TECH_INFORMATION,
GET_AI_INFORMATION, GET_QUANTUM_INFORMATION, CREATE_REMINDER, LIST_REMINDERS,
UPDATE_REMINDER, COMPLETE_REMINDER, CANCEL_REMINDER, UNSUPPORTED_CAPABILITY.

Critical semantic rules:
1. Negation: "I changed my mind. Don't cancel that reminder." => intent: GENERAL_CONVERSATION, isNegated: true, negatedAction: "cancel_reminder", communicativePurpose: "clarify", requiresClarification: false.
2. Explanatory questions: "What does cancelling a reminder do?", "Explain how deleting documents works." => intent: GENERAL_CONVERSATION, isExplanatoryQuestion: true, communicativePurpose: "ask_question", requiresClarification: false.
3. Preservation + single target:
   - "Keep reminder 1. Cancel reminder 2." => intent: CANCEL_REMINDER, parameters: {"reminderPosition": 2}, targets: [{"kind":"reminder","position":2}], excludedTargets: [{"kind":"reminder","position":1}], preservationNotes: ["keep reminder 1"].
   - "Don't touch the first reminder, but remove the second." => intent: CANCEL_REMINDER, parameters: {"reminderPosition": 2}, targets: [{"kind":"reminder","position":2}], excludedTargets: [{"kind":"reminder","position":1}].
   - "Keep reminders 1 and 3, cancel reminder 2." => intent: CANCEL_REMINDER, parameters: {"reminderPosition": 2}, targets: [{"kind":"reminder","position":2}], excludedTargets: [{"kind":"reminder","position":1},{"kind":"reminder","position":3}].
   - "Leave the other reminders alone. Only cancel the one about my meeting." => intent: CANCEL_REMINDER, parameters: {"reminderQuery": "meeting"}, targets: [{"kind":"reminder","query":"meeting"}], preservationNotes: ["leave other reminders alone"].
4. Contextual references: "Cancel the reminder we discussed earlier." => intent: CANCEL_REMINDER, targets: [{"kind":"reminder","refersToPrevious":true}], contextReferences: [{"kind":"reminder","position":null,"refersToPrevious":true}]. Set requiresClarification: true if the bounded context does not uniquely identify which reminder.
5. Multiple destructive targets or conflicting clauses (e.g., "Keep reminder 1. Cancel reminder 1." or "Cancel reminder 2 and 3"): set requiresClarification: true and list the ambiguity.
6. Ordinary greetings and jokes are GENERAL_CONVERSATION. Do not invent capabilities or IDs.

Original message:
{{original_text}}

Bounded persisted context:
{{bounded_context}}

---
id: language-understanding
version: 1
---

Interpret the owner's Telegram message for PIOS. Return only JSON matching this shape:

{
  "originalText": "exact original message",
  "interpretedText": "plain meaning",
  "normalizedText": "conservative normalization",
  "intent": "one existing PIOS intent ID",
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

Use the bounded context only to resolve references. Never invent a story, document, reminder, name, URL, date, time, amount, or identifier. Preserve negation and destructive targets exactly in parameters/entities. If intent or context is uncertain, set requiresClarification true and ask one concise clarification question in ambiguities. Ordinary greetings and jokes are GENERAL_CONVERSATION and should not imply a playbook or external action.

Original message:
{{original_text}}

Bounded persisted context:
{{bounded_context}}

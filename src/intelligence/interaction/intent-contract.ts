import { z } from "zod";
import { BRIEF_CATEGORIES } from "../../brief/brief-categories.js";

export const INTENT_IDS = [
  "GENERAL_CONVERSATION",
  "GET_SYSTEM_INFO",
  "UPDATE_STYLE_PREFERENCE",
  "GET_GENERAL_NEWS_BRIEF",
  "GET_CATEGORY_NEWS",
  "GET_TOPIC_NEWS",
  "GET_NEWS_FOR_TIME_WINDOW",
  "GET_STORY_LINK",
  "EXPLAIN_STORY",
  "CONTINUE_STORY_DISCUSSION",
  "LIST_TOPIC_WATCHES",
  "CREATE_TOPIC_WATCH",
  "REMOVE_TOPIC_WATCH",
  "SEARCH_DOCUMENTS",
  "DELETE_DOCUMENT",
  "GET_RESEARCH_INFORMATION",
  "GET_CAREER_INFORMATION",
  "GET_SCHOLARSHIP_INFORMATION",
  "GET_NIGERIA_TECH_INFORMATION",
  "GET_AI_INFORMATION",
  "GET_QUANTUM_INFORMATION",
  "CREATE_REMINDER",
  "LIST_REMINDERS",
  "UPDATE_REMINDER",
  "COMPLETE_REMINDER",
  "CANCEL_REMINDER",
  "UNSUPPORTED_CAPABILITY",
] as const;

export type IntentId = (typeof INTENT_IDS)[number];

export const intentIdSchema = z.enum(INTENT_IDS);

export const storyReferenceSchema = z.object({
  itemNumber: z.number().int().min(1).max(99).nullable().default(null),
  allItems: z.boolean().default(false),
  refersToPrevious: z.boolean().default(false),
});

export type StoryReference = z.infer<typeof storyReferenceSchema>;

export const documentReferenceSchema = z.object({
  documentId: z.string().uuid().nullable().default(null),
  query: z.string().max(120).nullable().default(null),
  position: z.number().int().min(1).max(20).nullable().optional(),
  sectionQuery: z.string().max(120).nullable().optional(),
  refersToPrevious: z.boolean().default(false),
});

export type DocumentReference = z.infer<typeof documentReferenceSchema>;

export const timeWindowParamSchema = z.object({
  label: z.string().max(120),
  hours: z.number().int().min(1).max(720),
  sinceIso: z.string().datetime().optional(),
  untilIso: z.string().datetime().optional(),
  timeZone: z.string().max(80).default("Africa/Lagos"),
  ambiguous: z.boolean().default(false),
});

export type TimeWindowParam = z.infer<typeof timeWindowParamSchema>;

export const stylePreferencesSchema = z.object({
  emojis: z.enum(["more", "minimal", "none"]).optional(),
  verbosity: z.enum(["brief", "balanced", "detailed"]).optional(),
  language: z.enum(["simple", "standard"]).optional(),
  structure: z.enum(["structured", "natural"]).optional(),
});

export type StylePreferencesPatch = z.infer<typeof stylePreferencesSchema>;

export const reminderReferenceSchema = z.object({
  reminderId: z.string().uuid().nullable().default(null),
  query: z.string().max(160).nullable().default(null),
  position: z.number().int().min(1).max(50).nullable().default(null),
  refersToPrevious: z.boolean().default(false),
});

export type ReminderReference = z.infer<typeof reminderReferenceSchema>;

export const resolvedIntentSchema = z.object({
  intent: intentIdSchema,
  confidence: z.number().min(0).max(1),
  topic: z.string().max(160).nullable().default(null),
  category: z.enum(BRIEF_CATEGORIES).nullable().default(null),
  timeWindow: timeWindowParamSchema.nullable().default(null),
  storyReference: storyReferenceSchema.nullable().default(null),
  documentReference: documentReferenceSchema.nullable().default(null),
  reminderReference: reminderReferenceSchema.nullable().default(null),
  watchName: z.string().max(80).nullable().default(null),
  watchKeywords: z.array(z.string().min(1).max(60)).max(12).nullable().default(null),
  stylePreferences: stylePreferencesSchema.nullable().default(null),
  needsClarification: z.boolean().default(false),
  clarificationQuestion: z.string().max(300).nullable().default(null),
  recommendedPlaybookId: z.string().max(80).nullable().default(null),
  reason: z.string().max(300).default(""),
  source: z.enum(["deterministic", "llm"]).default("deterministic"),
});

export type ResolvedIntent = z.infer<typeof resolvedIntentSchema>;

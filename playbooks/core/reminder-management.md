---
id: reminder-management
name: Reminder Management
version: 1.0.0
status: active
description: Creates, lists, updates, completes, cancels, and delivers time-zone aware reminders for the owner.
intents:
  - CREATE_REMINDER
  - LIST_REMINDERS
  - UPDATE_REMINDER
  - COMPLETE_REMINDER
  - CANCEL_REMINDER
requiredCapabilities:
  - reminder_store
  - reminder_cancel
  - scheduler_delivery
  - telegram_reply
toolboxAssets:
  - quality-gate-checklist
qualityChecks:
  - reminder_persistence_verified
  - reminder_schedule_verified
requiresOwnerApprovalFor:
  - cancel_reminder
---

# Purpose
Manages personal reminders, deadlines, recurring schedules, and urgent email/Telegram reminder alerts for the PIOS owner.

# Scope Boundary
- **What belongs here:** Creating one-off or recurring reminders (`daily`, `weekly`, `monthly`), listing active reminders, rescheduling or updating existing reminders, marking reminders complete, cancelling/removing reminders, and verifying timezone-aware scheduling (`Africa/Lagos` default, or explicit IANA timezones).
- **What does not belong here:** External Google Calendar / Apple Calendar syncing (not yet implemented — route calendar sync requests to `UNSUPPORTED_CAPABILITY`), news searching (`news-intelligence`), topic watching (`topic-monitoring`), and document management (`document-intelligence`).

# Execution & Evidence Rules
1. Never claim a reminder is saved unless `createReminder` / `updateReminderSchedule` / `completeReminder` / `cancelReminder` returns a verified persisted record.
2. When a request lacks a due date/time or contains ambiguous time expressions (e.g. bare `"at 7"` without AM/PM), ask one concise clarification question before persisting.
3. Preserve local wall-clock time across DST boundaries for explicit IANA timezones.
4. Confirm exact due timestamp and timezone in the owner's reply, along with recurrence and notification channel (`telegram`, `email`, or `both`).
5. Never invent scheduled notifications or deliver duplicate alerts for the same reminder occurrence.

# Practical Conversation Examples
- **"Remind me to submit the scholarship form tomorrow at 9am"** -> Resolves `CREATE_REMINDER`, parses `tomorrow 09:00` in `Africa/Lagos`, persists in `reminders`, confirms ID and due time.
- **"Remind me every Monday at 08:00 to review weekly priorities"** -> Resolves `CREATE_REMINDER` with `recurrence: weekly`, confirms weekly schedule.
- **"Remind me to call my advisor"** -> Ambiguous (missing date/time) -> asks *"When should I remind you about \"call my advisor\"?"*
- **"List my reminders"** -> Resolves `LIST_REMINDERS` and returns numbered active/pending reminders with due dates and recurrence labels.
- **"Move the scholarship reminder to Friday at 2pm"** -> Resolves `UPDATE_REMINDER` using reference lookup or `lastReminderId`, reschedules cleanly, confirms updated due time.
- **"Mark my scholarship reminder done"** -> Resolves `COMPLETE_REMINDER`, marks status `completed`, stops future pending notifications.
- **"Check my Google Calendar for Tuesday"** -> Does NOT enter this playbook; discloses honestly that external calendar integration is not built (`UNSUPPORTED_CAPABILITY`).

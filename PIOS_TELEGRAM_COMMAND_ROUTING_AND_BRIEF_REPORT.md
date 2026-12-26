# PIOS Iteration 2: Telegram Command Routing and Brief Workflow

**Date:** 2026-12-26  
**Scope:** command precedence, existing stored-news brief path, deterministic tests and local backend verification  
**Boundaries:** no scheduler, automatic delivery, schema/migration, dependency or provider changes; prior SSRF work and `layer7-review-bundle.txt` were preserved.

## 1. Root cause of `/brief` misrouting

The `/brief` handler was registered before the generic text handler, so registration order was not the defect. However, grammY's `bot.command("brief")` filter does not match text alone: it requires a Telegram message entity of type `bot_command` at offset zero, and a command addressed to a bot must match that bot's username. If the filter does not match, the later `bot.on("message:text")` handler passes the text to `handleTextMessage()`, which invokes the AI intent classifier. The observed schedule/reminder reply confirms that this fallback path ran.

The application stores incoming message text but not Telegram entity metadata, so the original update cannot now establish whether its entity was absent or failed the mention match. The deterministic suite reproduced the failure path with `/brief` text and no command entity. The fix no longer relies on that metadata.

## 2. Files changed

### Application and test

- [`src/telegram/bot.ts`](src/telegram/bot.ts): replaced the separate grammY command filters plus generic text fallback with one text router that recognizes leading-slash commands before generic handling. Kept owner authorization, update persistence/deduplication, overlap tracking, and the existing brief service call. Added injectable dependencies for isolated middleware tests.
- [`scripts/test-telegram-command-routing.ts`](scripts/test-telegram-command-routing.ts): new assertion-based tests using synthetic grammY updates and injected persistence, reply, brief and generic-message handlers.

### Maintained documentation

- [`docs/21-testing-and-quality-assurance.md`](docs/21-testing-and-quality-assurance.md): records the new suite, brief-reuse test and observed owner test history.
- [`docs/23-development-status.md`](docs/23-development-status.md): updates current Telegram evidence, test results and watch-restart status.
- [`HANDOVER.md`](HANDOVER.md): updates the request path and next owner verification.
- [`CHANGELOG.md`](CHANGELOG.md): records the routing fix and news-retrieval boundary.

- This report: `PIOS_TELEGRAM_COMMAND_ROUTING_AND_BRIEF_REPORT.md`.

## 3. Command precedence and compatibility

The text router treats any leading slash as command input; it handles `/start` and `/brief`, and returns an unsupported-command response for unknown or malformed slash commands. Slash commands do not reach the generic classifier. Ordinary text still reaches the existing handler, and brief replies continue through its existing reply-to-entity logic.

`/brief` still defaults to 24 hours. The documented numeric window remains 1–168 hours (`/brief 120`); invalid/out-of-range values retain the existing 24-hour fallback. Existing `parseInt` behavior also means `/brief 24h` resolves to 24; this was preserved, not introduced as a new command syntax.

## 4. Existing brief workflow

The dedicated command calls the existing `getBrief({ hours })`; it was not rebuilt. That service selects stored news, reuses eligible daily briefs, otherwise runs the existing Gemini selection/formatting path and saves the brief and numbered items. The command sends the formatted text and links the Telegram message to the saved brief so existing link/explanation replies can resolve it.

The middleware test verifies that `/brief` reaches the injected brief service with the expected window and sends its result; it also verifies saved-brief message linking. The existing `scripts/test-brief-reuse-rules.ts` ran against the owner-confirmed disposable development/test DB: both empty-brief reuse and non-empty-brief reuse printed `true`, and its temporary brief rows were cleaned up. It does not call Gemini.

Empty results now distinguish “no stored items in this window,” “no new items since the previous brief,” and “stories were checked but none selected.” The first two responses state that feed collection is manual. Brief-service failures are logged locally and return a generic retry message without sending exception details or stack traces.

**Evidence boundary:** routing and persistence/reuse behavior are verified; a new Gemini-selected brief from freshly collected feed items was not produced in this task. The owner has not yet tested `/brief` on Telegram after the fix.

## 5. Natural-language recent-news questions

No safe existing natural-language news retrieval was found. `findStoriesForBrief()` selects stories within a time window for briefing and excludes stories already used in previous briefs; it is not a query-relevance search. The generic answer prompt receives the owner's message and optional replied-to text, not stored news evidence. Feed collection is a separate manual script, `scripts/run-news-check-now.ts`.

Therefore no news-answer integration was added. The bot must not imply that it searched stored or live news for an ordinary question. A future iteration would need a bounded stored-evidence retrieval step, freshness disclosure and article citations before answering such questions.

## 6. Test results

| Command | Result |
|---|---|
| `npm run typecheck` | Passed, exit 0. |
| `npm run typecheck:scripts` | Passed, exit 0. |
| `npx tsx scripts/test-telegram-command-routing.ts` | **9 assertion-based cases passed**, exit 0. |
| `npx tsx scripts/test-brief-message-format.ts` | 9 printed checks passed. |
| `npx tsx scripts/test-brief-reply-parsing.ts` | 14 printed checks passed. |
| `npx tsx scripts/test-feed-parsing.ts` | 20 printed checks passed. |
| `npx tsx scripts/test-overlapping-message-tracking.ts` | All 6 scenario outputs matched expectations; the legacy script prints rather than asserts. |
| `npx tsx scripts/test-safe-http-fetch.ts` | All 17 SSRF/security checks passed. |
| `npx tsx scripts/test-brief-reuse-rules.ts` | Empty and non-empty brief reuse both printed `true`; temporary DB rows cleaned up. |

The new routing suite covers `/start`, `/brief` without a Telegram command entity, `/brief 120`, the existing `/brief 24h` parse behavior, unknown slash commands, generic ordinary text, empty stored-news response, safe failure response, unauthorized chat rejection before persistence, and duplicate-update suppression. It makes no Telegram API, Gemini or database calls. Tests use synthetic updates, not real Telegram messages.

## 7. Git status and dependencies

- Iteration 2 changed `src/telegram/bot.ts`, added `scripts/test-telegram-command-routing.ts`, and updated the four documentation files listed above.
- No dependencies or package manifests were changed in this iteration. The existing uncommitted package/feed changes belong to the earlier SSRF task and remain untouched.
- No schema, migration, config or environment file was changed. Nothing was staged or committed.
- The repository's documentation baseline and `layer7-review-bundle.txt` were already untracked; they remain unstaged and unmodified by this iteration. The report is also untracked.
- `git diff --stat` at completion: 5 tracked files, 153 insertions and 103 deletions (including the earlier SSRF work); the `src/telegram/bot.ts` portion is 96 insertions and 38 deletions. Untracked files are not included in that stat. The staged diff is empty; `git diff --check` reported no whitespace errors (only the existing package-file LF/CRLF notices).
- Exact `git status --short` at completion:

  ```text
   M package-lock.json
   M package.json
   M src/news/check-one-source.ts
   M src/news/read-story-page.ts
   M src/telegram/bot.ts
  ?? .env.example
  ?? CHANGELOG.md
  ?? HANDOVER.md
  ?? PIOS_COMPREHENSIVE_PROJECT_AUDIT.md
  ?? PIOS_DOCUMENTATION_VERIFICATION_REPORT.md
  ?? PIOS_SSRF_SECURITY_AND_LOCAL_TEST_REPORT.md
  ?? PIOS_TELEGRAM_COMMAND_ROUTING_AND_BRIEF_REPORT.md
  ?? README.md
  ?? docs/
  ?? layer7-review-bundle.txt
  ?? scripts/test-safe-http-fetch.ts
  ?? scripts/test-telegram-command-routing.ts
  ?? src/news/fetch-feed.ts
  ?? src/news/safe-http-fetch.ts
  ```

## 8. Local backend and polling

The pre-existing `npm run dev` / `tsx watch src/index.ts` process was already running, so no second instance was started. Watch mode restarted the application after the bot source edits. Startup output after the restart confirmed Fastify listening on port 3000 and Telegram polling started for the configured bot.

After restart, `/health` and `/health/db` both returned HTTP 200; the DB probe used the owner-confirmed disposable development/test database. The listener remained active on `0.0.0.0:3000` (PID 62896 at verification). No Telegram message was sent by this task.

## 9. Owner's next Telegram tests

1. Send `/start`; confirm the online response remains unchanged.
2. Send `/brief`; confirm it returns either a stored-news brief or the clear manual-collection/empty result, never the schedule/reminder response.
3. If desired, manually collect feeds in the development/test environment with `scripts/run-news-check-now.ts`, then retry `/brief`.
4. Send `/brief 120` to verify the documented custom window; `/brief 24h` currently resolves to 24 under the existing `parseInt` behavior.
5. Reply to a brief with `link for 1` and `explain 1` to confirm the existing reply workflow still works.
6. Send an unknown slash command such as `/unknown`; confirm the unsupported-command response. Send ordinary text and confirm it still uses the existing AI path.

## 10. Remaining limitations

- No post-fix phone-based `/brief` test has been performed; the owner must confirm it against Telegram.
- No fresh feed collection, live article retrieval, Gemini brief generation, live news search, webhook test or production test was performed.
- The existing database brief-reuse test is a disposable-DB check, not a complete isolated integration-test environment. No standard `npm test` runner or CI workflow is configured.
- Natural-language recent-news answers remain unsupported until stored evidence retrieval, age disclosure and citations are implemented.

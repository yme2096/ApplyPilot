# REST API

Base path: `/api`. JSON is UTF-8. Authenticated endpoints require `Authorization: Bearer <access token>`. API errors use a consistent `{ "code": "...", "message": "..." }` body.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Backward-compatible anonymous readiness check for PostgreSQL, Redis, and document worker; returns only `{ "status": "UP" }` or `{ "status": "DOWN" }` with HTTP 200 or 503. |
| GET | `/live` | Anonymous process liveness endpoint; returns HTTP 200 while the API process responds, independent of dependency health. |
| POST | `/auth/register` | Create account and issue token pair |
| POST | `/auth/login` | Authenticate and issue token pair |
| POST | `/auth/refresh` | Rotate refresh token |
| POST | `/auth/logout` | Revoke refresh token |
| POST | `/auth/password-reset/request` | Send a short-lived reset link. Returns `202` with a generic response when SMTP is configured; returns controlled `503 SERVICE_UNAVAILABLE` when SMTP is not configured. |
| POST | `/auth/password-reset/confirm` | Consume a single-use reset token, change password, and revoke refresh tokens |
| GET/PUT | `/profile` | Read/update candidate profile |
| GET/POST | `/profile/records/{education\|skills\|projects\|experience\|certifications\|achievements}` | List/create candidate-owned records |
| PUT/DELETE | `/profile/records/{kind}/{id}` | Update/delete a candidate-owned record |
| GET/POST | `/resumes` | List/upload original resume |
| GET | `/resumes/{id}/versions` | List immutable versions |
| POST | `/resumes/{id}/versions/{version}/review` | Save candidate corrections as a new version |
| POST | `/resumes/{id}/versions/{version}/tailor` | Tailor resume for a target job role and description |
| POST | `/resumes/{id}/versions/{version}/export?format=pdf\|docx` | Generate and persist a document export version |
| GET | `/resumes/{id}/versions/{version}/download` | Download the exact stored version document |
| GET | `/jobs` | List user's saved opportunities (supports optional `?status=...` query) |
| POST | `/jobs/discover` | Search the default public Arbeitnow feed or an optional company-selected official public Greenhouse/Lever board with a 2–100 character JSON `query` and optional `boardUrl`. Query matching occurs locally and is not sent to the source. Board URLs are restricted to HTTPS Greenhouse/Lever public career hosts and mapped to their documented public JSON APIs; redirects are not followed and responses are capped at 12,000,000 bytes. Oversized, malformed, unavailable or unsupported/private sources return controlled errors. Response includes per-job application links, source attribution, retrieval time, and stale-cache state. Search terms containing an email or phone number are rejected. Results are not saved until the candidate uses the existing confirmed import flow. Live local verification on 2026-12-09 returned 4 Arbeitnow matches and 25 Anthropic Greenhouse listings. |
| POST | `/jobs` | Save opportunity with automatic match score calculation |
| GET | `/jobs/{id}` | Read single saved job details |
| GET | `/jobs/{id}/match` | Retrieve detailed explainable match breakdown (matching/missing reqs, eligibility, relevant projects) |
| POST | `/jobs/analyze` | On-the-fly match score analysis for a role before saving |
| GET | `/jobs/{id}/questions` | Retired with HTTP 410 Gone; interview question generation is outside the active product scope. |
| PATCH | `/jobs/{id}` | Update job details, notes, or status (`saved`, `applied`, `interviewing`, `offered`, `rejected`, `withdrawn`) |
| DELETE | `/jobs/{id}` | Remove saved job opportunity |
| POST | `/jobs/import/greenhouse` | Ingest jobs from public Greenhouse board token or posting URL |
| POST | `/jobs/import/lever` | Ingest postings from public Lever site or posting URL |
| POST | `/jobs/import/rss` | Ingest from a public RSS / Atom feed; XML is DTD-disabled, capped at 2 MB / 500 entries, and common RSS/Atom publication dates are retained |
| POST | `/jobs/import/url` | Ingest job details via structured JSON-LD or OpenGraph web data |
| POST | `/jobs/company-research` | Retrieve only Organization JSON-LD or OpenGraph company facts from a supplied public company page; each returned fact includes its source URL and retrieval time, and absent facts remain unavailable |
| GET | `/jobs/import/logs` | Retrieve candidate ingestion history and error audit log |
| GET | `/bundles` | List candidate application bundles (optional `?jobId=...` or `?status=...`) |
| POST | `/bundles` | Prepare job-specific application bundle (links job, tailored resume, screening Q&A) |
| POST | `/bundles/bulk` | Atomically create 1–25 separate DRAFT bundles for distinct saved jobs; every item must name an exact owned resume version and jobs with an existing bundle are rejected with 409 |
| GET | `/bundles/{id}` | Retrieve application bundle details with resume download link |
| PATCH | `/bundles/{id}` | Update bundle status (`DRAFT`, `READY`, `IN_REVIEW`, `SUBMITTED_BY_CANDIDATE`), notes, or answers |
| POST | `/bundles/{id}/answers` | Add or update custom screening Q&A |
| DELETE | `/bundles/{id}` | Remove application bundle |
| GET/POST | `/applications` | List or create one unique candidate-owned application tracker per saved job; optional bundle creation copies exact resume ID/version and application answer snapshot |
| PATCH | `/applications/{id}` | Update tracked status/notes; APPLIED requires `candidateConfirmedApplied: true` |
| GET | `/applications/dashboard` | Return record-derived status counts, weekly/monthly creation activity, interview/offer/rejection counts and rates |
| GET/POST | `/applications/{id}/followups` | List or create per-application follow-up reminders with due date, reminder toggle and note |
| GET | `/followups` | List overdue, upcoming and completed follow-ups |
| PATCH | `/followups/{id}` | Edit an owned follow-up or mark it complete/reopen it |
| GET/PATCH | `/applications/{id}/interview-prep` | Retired with HTTP 410 Gone; historical interview-preparation data is preserved. |
| POST | `/applications/{id}/interview-prep/draft` | Retired with HTTP 410 Gone; interview answer generation is outside the active product scope. |
| GET | `/jobs/{jobId}/skill-gaps` | Compare saved role requirements with verified candidate skills and retrieve learning progress |
| PUT | `/jobs/{jobId}/skill-gaps/{skill}` | Update candidate learning progress (NOT_STARTED, IN_PROGRESS, PRACTICED, ADDRESSED) |
| GET | `/notifications` | List due and unscheduled in-app notifications for the signed-in candidate |
| PATCH | `/notifications/{id}/read` | Mark an owned in-app notification as read |
| GET/PUT | `/notification-preferences` | Read or update global in-app reminder preferences (follow-up, interview, preparation, status) |

## Abuse protection and runtime security

Public `POST /auth/register`, `/auth/login`, and `/auth/password-reset/request` use a Redis fixed-window counter. Public job import/analyze/company-research POST routes use a separate ingestion limit; `POST /answer-library/draft` and `/conversations/{id}/messages` use an AI limit. Retired interview-preparation routes return HTTP 410. Defaults are 20 auth, 30 ingestion, and 10 AI requests per 60 seconds per direct peer address. Configure with `APP_RATE_LIMIT_AUTH_MAX`, `APP_RATE_LIMIT_IMPORT_MAX`, `APP_RATE_LIMIT_AI_MAX`, and `APP_RATE_LIMIT_WINDOW_SECONDS`. Exceeding a limit returns HTTP `429`, JSON code `RATE_LIMITED`, and `Retry-After`. Forwarded IP headers are ignored. Redis connect and command timeouts default to 2 seconds (`REDIS_CONNECT_TIMEOUT`, `REDIS_COMMAND_TIMEOUT`); missing/unavailable Redis fails closed with HTTP `503`, code `RATE_LIMITER_UNAVAILABLE`, and `Retry-After: 5`.

The local Nginx frontend supplies a Content Security Policy and standard browser security headers. The web client uses same-origin `/api` proxying. `GET /api/health` checks PostgreSQL, Redis, and worker readiness and returns no service details. Checks run concurrently with a bounded 4-second deadline; the database pool connection timeout defaults to 3 seconds (`DB_CONNECTION_TIMEOUT_MS`). `GET /api/live` is an anonymous process-liveness probe and does not depend on those external services. The resume parser uses a 3-second worker connect timeout and 45-second request timeout, configurable as `APP_WORKER_CONNECT_TIMEOUT_SECONDS` and `APP_WORKER_REQUEST_TIMEOUT_SECONDS` in Compose.
| GET/POST | `/answer-library` | List or save candidate-authored reusable answers; save requires an exact excerpt from the candidate's own resume version or profile record |
| POST | `/answer-library/draft` | Ask the configured local Ollama model for an evidence-grounded draft; does not save it, and returns a controlled 503 if local AI is disabled/unavailable |
| PUT/DELETE | `/answer-library/{id}` | Update or delete a candidate-owned answer |

Answer-library writes require one or more evidence references. Resume evidence must cite an owned immutable resume version and an excerpt found in its extracted text; profile evidence must cite an owned record of a supported kind and an excerpt found in that record. The API rejects excerpts that cannot be verified. AI drafts return source type, source ID, version or profile record kind, and the exact supporting excerpt. A conservative lexical overlap check rejects drafts whose factual vocabulary diverges from the supplied evidence; this is a screening guard, not a semantic fact verifier, so candidates must review every claim. Drafts are never persisted automatically. Ollama-generated job prompts fall back to deterministic templates if local AI is disabled or unavailable.

Job match responses include `eligibilityStatus` (`ELIGIBLE`, `NOT_ELIGIBLE`, or `UNKNOWN`). The analyzer only returns a positive or negative result for an explicit graduation-year range that can be compared to the candidate's saved graduation year. Enrollment, work authorization, degree equivalence, experience-duration, and unstated requirements stay `UNKNOWN` until candidate review.

Further contracts are documented alongside domain implementation.

Phase 4 tracking schema is introduced by forward-only V10/V11 (**APPLIED / PASS**, Flyway version 11). Application records are unique per user and saved job. Creation from a preparation bundle takes an immutable copy of its exact resume ID/version and answer JSON; later bundle edits do not rewrite the snapshot. `APPLIED` requires explicit candidate confirmation. Dashboard metrics are calculated from stored records/statuses. Active interview-preparation screens and question/answer generation routes have been retired; historical interview data and the `INTERVIEW` application status are preserved. Live Ollama generation is historical evidence from an earlier workflow and is not the provider for the current chat workspace.

Dashboard clients request applications, summary metrics, saved jobs, follow-ups, notifications, and notification preferences independently. A failure in one section should be shown as unavailable with retry instead of being displayed as an empty result or zero metric. The retired interview-preparation routes return 410 Gone. Follow-up and application interview-status notifications remain separate from interview-preparation features.

Security review notes: API authentication remains bearer-token based and CORS uses the configured exact origin. Web tokens are tab-scoped in `sessionStorage`; reset tokens use a URL fragment. Public/expensive route limits fail closed when Redis is unavailable. `/api/health` checks DB, Redis, and worker. Authenticated browser journeys and failure-recovery checks passed in the isolated synthetic stack; see `PHASE_TEST_REPORT.md`. On 2026-12-09, a synthetic evidence-grounded answer draft was live-tested through the local Ollama provider and returned HTTP 200 with an exact evidence reference. Sample AI defaults remain disabled; the local `.env` explicitly enables Ollama. These checks do not establish production readiness.

The MV3 browser extension authenticates with `/auth/login`, reads the signed-in user's `/profile` and `/profile/records/{kind}`, lists only that user's `/bundles`, and updates bundle review/submission status through the owner-checked `PATCH /bundles/{id}` route. Tokens are held in `chrome.storage.session` by the extension and cleared on sign-out/session expiry; profile records are fetched on demand and not cached in extension storage. The extension can record `SUBMITTED_BY_CANDIDATE` only after the candidate explicitly confirms a manual submission. The API does not independently verify employer submission, and autofill is never treated as submission.

Bulk preparation accepts `{ "items": [{ "jobId": "…", "resumeId": "…", "resumeVersionNumber": 1, "applicationAnswers": [] }] }`. It creates one DRAFT bundle per job under a shared `preparationBatchId`; the whole request rolls back if any job is duplicated, already has a bundle, is not owned by the caller, or lacks an exact owned resume version. PATCH each job-specific draft with its corrected notes and answers and `status: READY` plus `resumeVersionApproved: true` only after candidate approval of that specific version. The API rejects a batch bundle's READY transition without that acknowledgement. Repeated submission of the same batch returns 409 instead of duplicating preparations. Bulk groups persist across reloads. Employer forms remain opened and autofilled one at a time using the extension; the batch API does not submit applications.

For attachment, the extension re-reads `/bundles` and accepts only a `READY` bundle with a `resumeId`, integer `resumeVersionNumber`, and exactly matching `/api/resumes/{id}/versions/{version}/download` path. It then uses the authenticated, owner-checked version download endpoint. The extension restricts files to PDF/DOCX and a 15 MB limit; it does not use the unversioned resume download route. Chrome file-input behavior remains portal-dependent and live verification is pending.

Password-reset requests do not disclose whether an email is registered. When SMTP is configured, unknown addresses receive the same accepted response as known addresses; a transient SMTP delivery failure is swallowed without persisting a token. When SMTP configuration is absent, the API returns the same controlled `503` before looking up the address.

The reset email places the one-time token in the URL fragment (`/#resetToken=...`), so the fragment is not sent in the initial HTTP request. After a successful password update, the frontend removes the fragment from browser history. Reset-link email delivery and address-bar behavior were not independently exercised in the Phase 5 Playwright run.
# Certification Vault (V12)

All routes below require an authenticated candidate session and scope records to that candidate. V12 must be applied before these routes are available.

- `GET /api/certifications?q=cloud&status=ACTIVE` lists/searches records; statuses are `ACTIVE`, `EXPIRING_SOON`, `EXPIRED`, `NO_EXPIRY`.
- `GET /api/certifications/{id}` returns one owned record.
- `POST /api/certifications` and `PUT /api/certifications/{id}` accept JSON fields `name`, `issuer`, `issueDate`, `expirationDate` (nullable), `credentialId`, `officialVerificationUrl`, `credlyBadgeUrl`, `scoreResult`, `candidateVerified`, and `reminderDays` (default `[90,30,7]`). URLs must be HTTPS. Dates are ISO `YYYY-MM-DD`; expiry cannot precede issue date.
- `DELETE /api/certifications/{id}` archives the record. Certificate files and metadata are retained privately.
- `POST /api/certifications/{id}/file` accepts multipart field `file`, PDF only, up to 10 MiB. The service checks PDF signature and EOF marker, SHA-256, and an injectable malware scanner hook. The default scanner is `NOT_CONFIGURED`; this is not a malware-clean verdict.
- `GET /api/certifications/{id}/file` returns the private PDF with an integrity header. No public storage URL is exposed.

Verification links are candidate-provided; ApplyPilot does not verify issuers or query/scrape Credly. Certification data selected for resume exports or preparation bundles is copied into an evidence-referenced snapshot and requires explicit candidate approval before a bundle advances to ready/submission-prepared status. Certificate PDFs are never attached to an employer submission automatically. Expiration reminder days are configurable per record, deduplicated by certification and interval, and can be disabled through the existing `PUT /api/notifications/preferences` `certificationReminders` setting.
# Chat conversations (V13–V14)

All routes below require a valid bearer token and scope conversations to the authenticated account. V13 has been verified in an isolated PostgreSQL environment. V14 is implemented in source and H2 integration-tested; PostgreSQL migration activation remains untested and must be verified in disposable PostgreSQL before any primary-database activation through guarded normal Flyway startup.

| Method | Route | Behavior |
|---|---|---|
| GET | `/api/conversations` | List the current user's latest 100 conversations. |
| POST | `/api/conversations` | Create a conversation. Optional body: `{"title":"Job search"}`. Returns 201. |
| GET | `/api/conversations/{id}` | Retrieve conversation, messages, tool executions, and durable confirmed-action results. Another user's or unknown ID returns 404. |
| PATCH | `/api/conversations/{id}` | Rename with `{"title":"..."}`. |
| DELETE | `/api/conversations/{id}` | Delete only this user's chat, messages, and tool executions; returns 204. Career records/files remain. |
| POST | `/api/conversations/{id}/messages` | Persist a user message and assistant response. Body: `{"content":"List my resumes"}`; content limit 4000 chars. |
| POST | `/api/conversations/{id}/actions` | Execute a user-confirmed `IMPORT_JOB_URL`, `IMPORT_GREENHOUSE`, `IMPORT_LEVER`, `IMPORT_RSS`, `CREATE_BUNDLE`, `UPDATE_PROFILE`, `TAILOR_RESUME`, `CREATE_APPLICATION`, or `UPDATE_APPLICATION_STATUS` action and persist its result. Supply a client-generated UUID `actionKey`; retries with the same key and identical payload replay the stored result, while a changed payload returns 409. Import actions require a public source URL; bundle/tailoring actions require `jobId`, `resumeId`, and `resumeVersionNumber`; application creation requires `jobId` and an owned READY preparation `bundleId`; status updates require the owned `applicationId` and `status`. `APPLIED` also requires `candidateConfirmedApplied:true`, sent only after the candidate confirms they already submitted externally. Profile edits allow a bounded field set (`fullName`, `location`, `graduationYear`, `jobType`, `salaryPreference`). `TAILOR_RESUME` reads the exact owned source version and saves a separate evidence-preserving version; review and PDF export are separate steps. No action clicks an employer's Submit button. |

The chat message endpoint is in the AI rate-limit category. `POST /api/conversations/{id}/stream` accepts the same `{"content":"..."}` body and emits server-sent `start`, `delta`, optional `notice`, and `done` events (`text/event-stream`). Async continuation is only reachable after the initial authenticated request. Chat remains usable with Gemini disabled and resolves supported account reads locally. Confirmed action results survive reload in conversation detail and are deleted only when that chat is deleted; application/resume records remain.

`GET /api/conversations/ai-status` reports whether Gemini is available for the current account; it never returns configuration secrets. Sample defaults are disabled; local Gemini is enabled only when `GEMINI_ENABLED=true`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and an exact synthetic-account email in `GEMINI_SYNTHETIC_EMAIL_ALLOWLIST` are configured. The allowlisted account email must end in `.test`, `.example`, or `.invalid`. The adapter uses `gemini-3.5-flash-lite` by default, SSE streaming and function calling; API keys are sent in a request header and are never logged. Human-readable personal identifiers in request/tool content are rejected, while opaque IDs/dates are excluded from PII scanning to avoid UUID false positives. Resume bytes and extracted resume text are never sent. Full profile/contact values are minimized by tool summaries. Google's free-tier terms state prompts/responses may be used to improve products, so the synthetic-only gate remains mandatory. No paid fallback is configured. **Live synthetic verification (2026-12-09): PASS** — configured-key model metadata request and generation returned HTTP 200; authenticated chat stream returned HTTP 200, emitted text deltas, executed the owner-scoped `list_saved_jobs` function, and completed a final assistant response. A synthetic account outside the exact allowlist reported `geminiAvailable=false`. User-confirmed billing tier is Free with paid billing off; the model API itself does not expose billing tier. Real-candidate Gemini processing remains blocked.

The model-supplied function registry is server-owned and read-only: it supports profile summary, resume metadata/version list, saved jobs, explainable job match/eligibility for an owned saved job, application history and answer/certification snapshots, database-derived dashboard metrics, certifications, follow-ups, and notifications. No arbitrary SQL, shell, file-system, or model-supplied HTTP execution is available. Separate client-confirmed V14 actions reuse existing services for edits and tracking. Uploaded resumes use the existing `POST /api/resumes` multipart route; certificates use existing `POST /api/certifications` then `/api/certifications/{id}/file` endpoints. These file contents remain on the private document-storage path and are not attached to model prompts. Public job import, exact-version tailoring, DRAFT bundle preparation, tracking creation, and application status changes require explicit confirmation; APPLIED requires a second confirmation that external submission already occurred. V14 persists action outcomes and supports idempotent retries. The UI never submits an employer application. The pending confirmation card itself is still browser-session state until the user confirms.

The existing manual routes remain available. Chat supports confirmed bounded profile updates as conversational onboarding, imports from candidate-provided public job/ATS/feed URLs (not general keyword web search), exact-version resume tailoring with separate PDF export, evidence-selected answer drafting, and exact historical resume retrieval. Application cards display the stored resume/version and answer/certification snapshots when available; a confirmed READY bundle can be copied into tracking while preserving the snapshots, and APPLIED can be recorded only after a second explicit confirmation that submission already occurred externally. Broad extension context handoff remains in existing workspace/extension flows; no chat action clicks an employer's Submit button. No existing submitted application or resume history is rewritten.

The chat answer composer reuses `GET /api/resumes/{id}/versions`, `POST /api/answer-library/draft`, and `POST /api/answer-library`; it asks the candidate to select a job, exact resume version and exact excerpts first. Draft generation uses the existing optional local Ollama abstraction, validates cited excerpts/unsupported claims server-side, and returns an editable unverified draft. Saving is an explicit candidate action. An optional selected DRAFT bundle is updated with the evidence references in `applicationAnswers`; READY and APPLIED transitions are not performed by this composer. Live Ollama through this new chat UI is NOT TESTED in the current continuation.

### Current Ollama chat behavior — 2026-12-09

`GET /api/conversations/ai-status` now returns `{geminiAvailable,ollamaAvailable,available,provider}`. For the exact allowed synthetic account it selects Gemini; otherwise, if the configured local model answers `/api/tags`, it reports `provider=ollama`. It does not disclose API keys or candidate data.

`POST /api/conversations/{id}/stream` uses Gemini only for the exact synthetic allowlist. For other accounts with `LLM_PROVIDER=ollama`, it sends a bounded recent conversation and current request to the local model for a structured read-tool choice. The API accepts only a fixed allowlist, validates arguments, and executes via the authenticated user's data scope. It then streams a response generated from the minimized tool summary and request. No write, upload, file-read, arbitrary HTTP, or employer-submit tool exists. If local AI is unavailable, chat emits a safe notice and account/workspace controls remain available. `LLM_RETRY_COUNT` and `LLM_RETRY_DELAY_MS` configure a bounded retry for transient provider errors. **Live synthetic Ollama chat: PASS** (HTTP 200, 26 delta frames, persisted assistant answer, `list_applications` tool call; 2026-12-09). Full details and limits are in the phase test report.

The MV3 extension popup now has a navigation link to the local chat URL. It deliberately does not transfer extension credentials into web storage; the candidate authenticates the web workspace separately. Real Chrome verification remains NOT TESTED.

## Application agent control plane (V15; primary migration applied)

All candidate-facing `/api/agent/**` routes require bearer authentication and use the authenticated user ID. `GET/PUT /api/agent/settings` reads or updates per-user mode/preferences. `POST /api/agent/tasks/discover` queues attributed permitted-feed discovery; `POST /api/agent/tasks/prepare` queues deterministic eligibility and exact-source-version tailoring that creates a candidate-review DRAFT bundle. `GET /api/agent/tasks` and `/activity` return owner-scoped queue/activity state. `POST /api/agent/pause`, `/resume`, `/start`, and `/stop` control background preparation work. Task keys are unique per owner and task type; workers use bounded leases/retries and skip locked rows. Discovery filters target role/location and internship preference; unknown graduation/eligibility facts are not inferred.

### Controlled fixture browser execution (V16 migration active; queue execution pending)

`POST /api/agent/tasks/execute-fixture` accepts `{ "idempotencyKey": "...", "bundleId": "<UUID>", "fixtureKind": "greenhouse|lever", "scenario": "STANDARD|LEGAL_REVIEW|AMBIGUOUS_COMMIT|CRASH_BEFORE_SUBMIT" }` and returns HTTP 202 with `{taskId,status:"QUEUED",fixtureOnly:true}`. The bundle must belong to the authenticated user, be READY, have an exact approved PDF resume version, and have its certification snapshot approved. This route rejects non-synthetic accounts (`@example.test`) regardless of configuration. Repeated requests for the same owner/bundle return the same task; V16 adds the queue constraint/index that enforces one fixture task per bundle.

The Java worker loads the owner-scoped resume file by exact resume ID/version, verifies its stored SHA-256 and PDF signature, and sends only the synthetic profile fields, approved answer snapshot, exact PDF bytes/hash, and task metadata to the internal fixture service. The worker accepts fixed local Greenhouse/Lever-style fixture types only; it accepts no employer URL. The optional `browser-executor` Compose profile is disabled by default and attached only to an internal Docker network. Its HTTP endpoint uses a minimum 32-character worker token. The internal pre-submit state check `GET /api/agent/internal/fixture-tasks/{taskId}/active` is protected by `X-Agent-Worker-Token` and is not a candidate API.

The fixture executor checks the attached file's SHA-256 in Chromium and stores idempotent confirmation receipts in its separate persistent fixture volume. Java accepts a confirmation only when its task key, answer snapshot, resume ID/version/hash, and confirmation ID match the approved bundle. Success is recorded as `applicationStatus: NOT_SUBMITTED`; no application-history record is created. Legal declarations return `NEEDS_ATTENTION`; the fixture has no external network route and cannot submit an employer application. `AP_BROWSER_EXECUTOR_ENABLED` defaults false, and runtime execution additionally requires OVERNIGHT mode and the normal host-memory gate.

**Status:** API/worker source integration, V16 migration, fixed ATS-style fixtures, and an isolated integration test script are IMPLEMENTED. V16 was applied to the primary database by normal guarded API startup after validating a fresh paired backup. The primary API returned HTTP 200 and counts remained unchanged. The isolated API also started healthy, applied V1–V16 from a dedicated empty test volume, and returned HTTP 200. Host RAM then fell below the task threshold, so no queue task was executed; live Playwright form filling, receipt verification, and recovery are **NOT TESTED**. See `QA_ARTIFACTS/agent-execution-continuation-2026-12-15.json`. This fixture capability is not real-employer automation.

V15 and V16 are applied to the primary PostgreSQL database through normal Flyway startup; the V16 activation followed a verified paired backup. Current configuration defaults `app.agent.autopilot.enabled=false`; the scheduler can be independently disabled with `app.agent.scheduler.enabled=false`. Real employer submission remains deliberately unavailable: the backend policy always denies it, `autoSubmissionEnabled=true` is rejected, and generated bundles remain DRAFT. The earlier live synthetic API workflow verified discovery enqueue/retry idempotency, pause/resume/stop, preparation, exact resume ID/version and PDF hash in a DRAFT bundle, and absence of an application submission. The new queue-to-Playwright fixture execution, scheduled discovery trigger, and queue recovery across API/worker restart remain NOT TESTED because the host memory gate paused the isolated workload. Do not treat this control plane as an autonomous real-application agent. The Qwen model benchmark found 6/10 strict cases for qwen2.5:3b and 2/10 for qwen3:4b; neither model passed the safety bar.

Background queue safety: `AgentResourceBudget` reads Redis keys written by the local Windows resource watcher. Missing/stale host state or Redis errors fail closed before claiming a task. Runtime pacing is DAYTIME (one task start per minute) or OVERNIGHT (one per five seconds; scheduled discovery gated to overnight). Host memory pause/resume thresholds and local controls are documented in `LOCAL_DEVELOPMENT_GUIDE.md`. This resource gate does not add a submission capability.

## System maintenance API

All routes require the signed-in candidate's bearer token. No account identifier is
accepted from the caller.

- `GET /api/system` returns account-scoped task counts, recent failures, source and
  scheduler timestamps, storage usage, AI state and last device contacts.
- `POST /api/system/contacts/{component}` records a contact for
  `WINDOWS_BRIDGE` or `CHROME_EXTENSION`.
- `POST /api/system/retry/{id}` queues only an owned failed PREPARE task.
- `POST /api/system/refresh-sources` queues discovery with a 15-minute deduplication window.
- `POST /api/system/clear-expired-cache` removes only expired in-memory public feed entries.
- `GET /api/system/diagnostics` returns a sanitized operational report.

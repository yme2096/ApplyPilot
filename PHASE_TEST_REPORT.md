# Phase Test Report

Updated: 2026-12-09

## Comprehensive local QA continuation — 2026-12-11

- **PASS:** Backend `mvn -B test`: 106 passed, 0 failed/errors/skipped. Frontend `npm test -- --run`: 7 files / 49 passed. Extension `npm test -- --run`: 24 passed; build passed. Worker `python -m unittest -v test_app` in a read-only, network-disabled helper: 4 passed.
- **PASS:** Isolated Playwright E2E: 6 passed, 0 failed, 1 skipped. The live Greenhouse source check was skipped because its public posting was unavailable/no import was returned. Isolated recovery suite: 7 passed. E2E and recovery used only `applypilot-e2e-*` volumes.
- **PASS:** Full frontend production build passed (1708 modules; JS 450.57 kB / 136.11 kB gzip; CSS 38.36 kB / 9.16 kB gzip). `docker compose build web` passed; only the web service was recreated. `http://localhost:5174/` returned HTTP 200.
- **FIXED / PASS RETEST:** Mobile collapsed navigation showed an “Explore” label due to nested `.navcount` text remaining visible. Added a narrow viewport CSS rule and regression assertion. Targeted authenticated Applications Playwright test passed 1/1; mobile screenshot recaptured. First HTTP probe used the wrong port (3000); configured port 5174 returned 200.
- **PASS:** Isolated paired restore using the existing manifest `applypilot-20261211-132037-874.manifest.json`. Restored PostgreSQL 16.15/Flyway V14 and record counts users=71/jobs=126/resumes=33/applications=12. The 28 resume files matched original relative paths, sizes, and SHA-256; original resume volume was unchanged. Successful and partial restore-test volumes remain isolated and retained.
- **PASS — bounded performance:** Isolated 250-job test: login p50/p95 374.23/529.39 ms (max 915.79 ms); profile 15.44/21.40 ms; resume metadata 15.73/24.04 ms; job listing p95 135.97 ms; matching p95 40.28 ms; dashboard p95 17.88 ms; bulk preparation for 25 jobs 820.98 ms. Not production SLAs.
- **TOTAL:** 197 unique automated cases, 196 pass, 1 skipped, 0 failed; one targeted browser test was executed again after the fix and passed (198 executions). See `QA_TEST_MATRIX.md` and `QA_FINAL_REPORT.md` for scope and limitations.
- **NOT TESTED:** Requested 50 distinct AI prompt campaign; three complete simulated-submission and post-restart historical resume journeys; manual Chrome popup/auth/live ATS; broad document edge-case corpus; full keyboard/theme/accessibility audit; CPU/RAM/sustained session/AI TTFT; comprehensive security fuzzing. Do not treat this report as full release acceptance.

| Area | Result | Evidence |
|---|---|---|
| Password-reset route and missing SMTP response | PASS | `mvn test -Dtest=AuthIsolationTest#password_reset_request_without_smtp_returns_503`: 1 test passed after allowing the Spring `/error` dispatch. Docker API returned matching 503 responses for both known and unknown addresses while SMTP was unconfigured. |
| Password-reset service unit tests | PASS | `mvn test -Dtest=PasswordResetServiceTest`: 5 tests passed for hashed token persistence, successful consume/revocation, single use, expiry, unknown email, and SMTP failure privacy. |
| Backend test suite | PASS | Latest full `mvn test`: 60 tests, 0 failures, 0 errors. Includes existing auth/isolation, resume/job/bundle flows and Phase 4 status/AI grounding tests. |
| Profile records CRUD | PASS | Live API create/read/update/delete verified for education, skills, projects, experience/internships, certifications, and achievements. Temporary test user/rows removed afterward. |
| Resume PDF flow | PASS | Live Compose PDF upload, worker extraction with 3 evidence records, original download, review-created version 2, PDF/DOCX export versions 3/4, and both export downloads verified. Temporary QA data/files removed. |
| Resume DOCX flow | PASS | Live Compose DOCX upload, worker extraction with 4 evidence records, and original download verified. Temporary QA data/files removed. |
| Flyway migration history and V9 | PASS | Before activation, the live database was at V8 with no `preparation_batch_id` column/index. A verified custom-format `pg_dump` was saved at `C:\Users\hp\AppData\Local\ApplyPilot\backups\applypilot-pre-v9-20261103-140434.dump`. Rebuilt/restarted only the API; normal Flyway startup validated 9 migrations and applied V9 successfully. The history table now records V1–V9 success; the new column and partial index are present. No manual Flyway history edits or volume recreation occurred. |
| Frontend production build | PASS | `npm run build` completed; Vite emitted production assets. |
| Frontend tests | PASS | `npm test`: 7 tests across two files. Four cover job discovery; three cover multi-job duplicate filtering, per-job exact version selection, and partial-save retry behavior. |
| Running Compose services | PASS | Rebuilt/restarted only the API and web services. Web returned HTTP 200, unauthenticated API returned HTTP 401; API, web, PostgreSQL, Redis, and document worker are running (PostgreSQL/Redis/document-worker healthy). Named `applypilot_postgres_data`, `applypilot_redis_data`, and `applypilot_resume_data` volumes remain present. Served web bundle includes the multi-job and consolidated-review UI strings; actual user interaction remains NOT TESTED. |
| Live individual bundle API workflow | PASS | In the running API, `POST /bundles` returned 201, `PATCH /bundles/{id}` with corrected candidate answer/notes and `status: READY` returned 200, and GET confirmed the exact resume ID/version, READY state, and corrected answer. The test bundle and uniquely named job were removed. Employer-page autofill and final submission remain NOT TESTED. |
| Live bulk API workflow | PASS | Against the running API, created two job-specific bundles with one batch ID; GET detail returned HTTP 200 for each and GET `/bundles` returned both batch items. Editing separate answers/notes worked. An invalid version update returned 404; retry with the selected version succeeded. READY without `resumeVersionApproved` returned 400; approved READY transition succeeded. Duplicate bulk create returned 409. Cross-user bundle and foreign-job bulk access each returned 404. Draft DELETE returned 204; subsequent GET returned 404. |
| Bulk data persistence after API restart | PASS | After cancellation of one draft, restarted the API and retrieved the remaining READY bundle. Its batch ID, answer, notes, status, and related saved job were still persisted. Created QA jobs/bundles were removed via owner-scoped APIs; the temporary second account was deleted only after confirming it held no jobs, resumes, bundles, or candidate records. Existing QA account remains with its original 101 jobs and one resume; no bundles were left behind. |
| Exact resume version API download | PASS | Authenticated GET of the QA account's selected `/resumes/{id}/versions/1/download` returned HTTP 200 before the bulk workflow. No file bytes or personal resume content were emitted in output. Actual extension-to-form attachment remains NOT TESTED. |
| Password reset configured-sender flow | PASS | `PasswordResetIntegrationTest` uses a configured mock `JavaMailSender` and verifies accepted request, hashed token persistence, token consumption, new-password login, old-password rejection, and replay rejection. Service unit tests cover expiry, unknown email, missing SMTP, and transient delivery failure privacy. |
| Real SMTP provider delivery | BLOCKED | SMTP credentials/provider are not configured in `.env`; actual external email delivery cannot be exercised. The API returns the documented controlled 503 when SMTP is unconfigured. |
| API error response contract | PASS | Runtime checks verified JSON `{code,message}` responses for unauthenticated access (401), unsupported upload content type (415), and missing SMTP configuration (503). |
| Job discovery, match, and bundle flow | PASS | Compose smoke test created a manual role, retrieved its explainable match, created/updated a preparation bundle, and cleaned up the test data. Backend tests cover user isolation and anti-SSRF / restricted LinkedIn URL handling. |
| Public Greenhouse and Lever integrations | PASS | Live Compose API imported 674 public Greenhouse roles from the `stripe` board and 10 public Lever roles from `leverdemo`. The temporary account and all imported job/log rows were removed; database checks confirmed zero QA rows remained. |
| RSS/Atom parser behavior | PASS | Four offline unit tests cover RSS fields and RFC 1123 dates, namespaced Atom alternate links and ISO dates, DOCTYPE/XXE rejection, 2 MB feed size limit, and 500-entry cap. Public We Work Remotely feed import also passed live. |
| Structured JobPosting parser | PASS | Three offline tests cover nested JSON-LD `@graph`, array `@type`, employer, location, posting date, requirements, malformed/unrelated content, source/retrieval metadata, and a distinct application URL. A live public Greenhouse posting URL also imported successfully. |
| Job duplicate detection | PASS | Three unit tests cover external source ID, posting URL, case-insensitive title/company, and blank IDs. Live repeated Greenhouse URL import returned 0 new / 1 skipped; repeated RSS import returned 0 new / 100 skipped. |
| Explainable skill matching | PASS | Matching now ignores profile skills that are not marked verified and compares multiword requirements by tokens. Existing match API smoke test plus full backend suite pass. |
| Eligibility analysis | PASS | Four focused tests cover explicit graduation-year range eligible/ineligible decisions and UNKNOWN for enrollment, work authorization, missing years, or postings without explicit criteria. Other criteria remain UNKNOWN for candidate review. |
| Company metadata parser | PASS | Three offline tests cover Organization facts, OpenGraph fallback, per-fact source URL and retrieval timestamp, and empty/unavailable metadata without inference. Live endpoint/UI result is covered in the row below. |
| Company research endpoint and UI | PASS | Live API and browser check against Stripe's public newsroom information page returned one OpenGraph description with source URL and retrieval time. Because that page metadata had no company name, response/UI now labels the result `PARTIAL` rather than implying a complete company profile. |
| Bounded public-source fetching | PASS | Public responses cap at 2 MB; redirects are validated. Invalid loopback URL returned controlled HTTP 400, an unavailable Greenhouse posting returned controlled `FAILED`, and a public HTML page submitted as a feed returned controlled `FAILED`. Parser unit tests safely reject malformed/DOCTYPE and oversized XML. Redirect chains were not exercised end to end. |
| Live structured job URL import | PASS | Direct public Greenhouse job URL `https://boards.greenhouse.io/stripe/jobs/8172503` imported one current `Abuse Research Engineer` listing with company, location, description, and application URL. PostgreSQL query confirmed original source URL, UTC retrieval timestamp, and application URL in `raw_data`. Missing structured fields retain safe defaults; malformed/unavailable job tests return controlled errors. |
| Live RSS/Atom feed import | PASS | Public We Work Remotely RSS feed `https://weworkremotely.com/remote-jobs.rss` returned 99 imported entries and 1 skipped on first run; sampled entries included job links and parsed publication timestamps. Repeated import added 0 and skipped 100. Database query confirmed source and retrieval metadata on all 99 imported feed rows. |
| Job persistence after API restart | PASS | Restarted only the API container. Authenticated `/api/jobs` returned 101 jobs afterward, including the Greenhouse role and RSS records. PostgreSQL and Redis containers/volumes were left intact. |
| Live ownership and cross-user isolation | PASS | PostgreSQL confirmed imported rows’ `user_id` matches the logged-in QA account; its `/api/jobs` list returned 101 rows. `AuthIsolationTest#job_saving_and_user_isolation` verifies a second authenticated user lists no jobs from the first. |
| Answer draft evidence provenance | PASS | Draft responses include exact source type/id/version or profile record kind with the quoted excerpt; the UI displays those citations. Four focused tests reject unsupported project/experience wording, unsupported numeric claims, weak overlap, and empty evidence. This lexical guard is not semantic entailment. |
| Role-specific question prompts | PASS | Backend suite verifies `GET /api/jobs/{id}/questions` returns role/skill prompts for an owned saved job. With AI disabled it returns deterministic templates; Ollama output is used only when configured. |
| Evidence-backed answer library | PASS | Live Postgres API smoke test created, updated, and deleted an answer referencing an owned profile record; an invented excerpt was rejected with HTTP 422. Temporary QA records and accounts were removed. |
| Answer-library page / question prompt UI | PASS | In a local browser session, uploaded/parsed a synthetic QA PDF, saved and displayed an answer with its exact excerpt, and opened role-specific questions for a saved job. Signed out and removed the temporary account, answer/job/resume rows, stored PDF, and local fixture; verified no QA rows remained. |
| Chrome extension tests | PASS | `extension/npm test`: 20 tests passed. Vitest/jsdom suite covers portal selector detection, known/unknown/missing fields, legal confirmation, dropdown/checkbox mapping, preserving existing values, exact bundle/resume/version matching, successful attachment simulation, portal refusal, existing file preservation, unsupported/ambiguous upload controls, duplicate suppression, and no-submission behavior. These are automated DOM tests, not live Chrome tests. |
| Chrome extension TypeScript build | PASS | `extension/npm run build` completed TypeScript checking and emitted Manifest V3 background, popup, and content-script bundles. |
| Extension browser authentication and session storage | IMPLEMENTED / NOT TESTED | Login/logout uses local API; access and refresh tokens are kept in Chrome session storage only and removed on logout/session expiry. No token/profile logging or profile cache. Chrome was not modified; user manual checklist is in `extension/README.md`. |
| Extension live ATS compatibility | NOT TESTED | No live Greenhouse, Lever, Ashby, Workday, or generic employer form was opened. No Chrome popup, authentication, session-expiry, or real file-input test was run. Automated DOM fixtures are not live portal verification. |
| Extension field mapping safeguards | PASS | Unit tests verify unknown fields stay untouched, missing degree/major/notice-period values are not invented, legal/work authorization values require explicit confirmation, dropdowns require matching options, checkboxes use explicit mapped values, and existing user values remain unchanged. |
| Extension resume attachment | IMPLEMENTED / AUTOMATED PARTIAL | Candidate-triggered action fetches only the canonical versioned route for a fresh READY bundle; checks resume ID/version, PDF/DOCX MIME, 15 MB limit, and targets one unfilled, unambiguous resume input. Automated DOM simulation passes for success, portal refusal, and preservation of an existing file; mismatch and missing/unsupported/ambiguous input checks pass. Authenticated version download is live PASS; actual Chrome/file-input acceptance is NOT TESTED. |
| Bulk preparation API | IMPLEMENTED / PASS | `POST /api/bundles/bulk` creates 1–25 separate DRAFTs under one persistent batch ID in one transaction. Requires distinct owned jobs and exact owned resume versions. Rejects existing job preparations and duplicate items; service tests cover creation/version assignment, duplicate conflict, incomplete/duplicate input, and READY approval acknowledgement; an API integration check covers authentication and invalid batches. Cross-user live use is NOT TESTED. |
| Bulk consolidated review UI | IMPLEMENTED / PASS (AUTOMATED LOGIC) | Batch drafts persist for reload, each job has separate editable answers and notes, each selected version needs an individual approval check before `READY`, cancellation only deletes unapproved bundles, and per-item save failures can be retried without recreating bundles. Frontend tests cover duplicate filtering, exact version choices, and partial-failure retry. Manual browser interaction is NOT TESTED. Candidates select existing resume versions; automatic tailoring and AI answer generation are not included. |
| Extension submission state | IMPLEMENTED / PASS | Autofill updates the bundle to `IN_REVIEW`; the extension has no submit action. It records `SUBMITTED_BY_CANDIDATE` only after the candidate checks the explicit manual-submission confirmation. Employer-side confirmation is not available. |
| Extension duplicate prevention | PASS / LIMITED | Automated test verifies that jobs with an existing candidate-confirmed submission are hidden and duplicate READY bundles for the same saved job are collapsed. External applications not recorded in ApplyPilot cannot be detected. |
| Extension retry/recovery | IMPLEMENTED / NOT TESTED | Operations return clear error messages; retry preserves already populated inputs and status updates do not create application records. No live browser interruption/retry test was run. |
| URL import SSRF guard | PASS | Backend tests reject loopback, RFC1918, integer-form loopback, IPv6 loopback, URL credentials, private suffixes, and restricted LinkedIn paths with HTTP 400. |
| Redirect destination validation | IMPLEMENTED | Automatic redirects are disabled; each redirect destination is revalidated before a follow-up request. Redirect chains were not exercised end to end. |
| Ollama provider adapter | PASS | Six local-stub unit tests cover disabled mode, chat JSON request, missing model, timeout, malformed model response, and rejection of remote hosts. No external or paid API calls occur. |
| Ollama configuration | IMPLEMENTED | Configurable local base URL, provider, model, and timeout; default model is `qwen2.5:3b`, `LLM_PROVIDER=none` keeps AI disabled by default, no API key is used, and only local Ollama hosts are accepted. No install or model-download command was run. |
| AI-disabled answer draft API | PASS | With a valid owned resume excerpt and AI disabled, `POST /api/answer-library/draft` returns controlled 503; manual answer creation remains available. |
| AI draft button UI | PASS | Local browser test enabled the button after entering the question and exact owned resume excerpt, called the endpoint, and displayed the explicit AI-disabled/manual-answer fallback. |
| Ollama local health check | BLOCKED | `ollama` is not installed (`Get-Command ollama` found no executable); `http://localhost:11434/api/tags` timed out. |
| Live Ollama inference and evidence-based answer | BLOCKED / NOT TESTED | No Ollama process or `qwen2.5:3b` model is available, so no actual model generation, resume-evidence answer, model-backed unsupported-claim rejection, or live UI generation was attempted. No Ollama software/model was installed or downloaded. |
| AI safety and unavailable behavior without live Ollama | PASS | Existing tests verify disabled API response, empty/unsupported evidence rejection, lexical unsupported-claim rejection, missing model, malformed model response, timeout, and remote-host rejection using unit/local HTTP stubs. Candidate-facing code returns a controlled fallback and keeps the answer editor usable. |
| Company information retrieval | PASS | Live API and browser check retrieved a public OpenGraph fact with its source URL and timestamp; the UI correctly marked metadata without a company name as partial. |
| Compose configuration | PASS | `docker compose config --quiet` passed for the existing setup and for the opt-in Ollama override. The override was not applied. |

## Phase 4 database activation and integration (2026-11-03)

| Area | Result | Evidence |
|---|---|---|
| V10/V11 backup and migration | PASS | Existing DB version was checked. Custom-format backups `C:\Users\hp\AppData\Local\ApplyPilot\backups\applypilot-pre-v10-20261103.dump` and `...\applypilot-pre-v11-20261103.dump` were created and archive-verified. API used normal Flyway validation/startup; history records V11 success. No manual history editing or volume reset. |
| PostgreSQL/Compose safety | PASS | API and web were the only rebuilt/restarted services. PostgreSQL, Redis, and document worker stayed running; health checks are healthy for DB/cache/worker. PostgreSQL, Redis, and resume volumes remain present. |
| Application create, snapshot and duplicate prevention | PASS | Live HTTP + SQL checks confirmed exact resume ID/version and answer JSON snapshot. Duplicate application was rejected with 409. |
| APPLIED confirmation and ownership | PASS | APPLIED without candidate confirmation returned 400; explicit confirmation was accepted. A second test user could not access the application (404). |
| Dashboard metrics | PASS | Live dashboard totals/status distribution matched the test user's database records, including interview/offer/rejection-derived fields and weekly/monthly activity. |
| Follow-ups | PASS | Live create, edit, overdue/upcoming categorization and complete operations passed. Follow-up data remained available after API restart. |
| Interview preparation | PASS | Job-associated prompts were returned; an edited answer persisted in PostgreSQL and remained after API restart. Scheduled interview update succeeded. |
| Skill gaps | PASS | Only explicitly verified candidate skills counted as matched; missing and unverified/uncertain skills remained distinct. Progress update round-trip passed. |
| Notifications and preferences | PASS | Global preferences were read/updated; status/scheduled-interview notifications were listed and read state persisted after API restart. Ownership was exercised for user-scoped routes. |
| Optional AI interview answer drafts | IMPLEMENTED / BLOCKED LIVE | Existing Ollama abstraction is used with supplied resume evidence and citations; unsupported claims are screened and drafts are not automatically saved. AI-disabled endpoint returned controlled 503. No local Ollama/model was available, so actual generation was NOT TESTED. |
| Frontend runtime | PASS / NOT TESTED | Web returned HTTP 200 and rebuilt Phase 4 assets were served. Frontend test suite and production build passed. Authenticated screen walkthrough, responsive layout, and accessibility were NOT TESTED because local browser use is disabled in Work settings; no UI interaction was performed. HTTP/assets do not prove those UI properties. |
| Backend tests | PASS | Full `mvn test`: 60 passed, 0 failures, 0 errors. |
| Frontend tests/build | PASS | `npm test`: 9 passed across 3 files; `npm run build`: passed. |
| Extension tests/build | PASS | `npm test`: 20 passed; `npm run build`: passed. This is regression coverage, not real browser verification. |
| API restart persistence | PASS | After API restart, application list, follow-up, interview answer and notification read state were retrieved successfully. |
| Phase 3 Chrome checks | NOT TESTED | Existing Chrome profile was not modified. Popup, login/session recovery, real ATS detection and actual file-input attachment remain for manual verification. |

Phase 4 remains **IMPLEMENTED / IN PROGRESS**, not complete. Live database-backed flows and requested automated regressions passed. Authenticated frontend/accessibility walkthrough and actual local Ollama generation remain **NOT TESTED** (Ollama unavailable). Phase 3 remains **IN PROGRESS**; Phase 5 has not started.

## Phase 4 finalization and Phase 5 readiness review (2026-11-03)

| Area | Result | Evidence |
|---|---|---|
| Dashboard integration tests | PASS | Added 11 React Testing Library tests with API mocks for loading, dashboard rendering, tracked-job filtering/create, APPLIED confirmation, follow-up note/date/reminder editing, interview scheduling, interview-answer edit/save, evidence citations, AI-disabled editing, partial API failure/retry, empty state, preference save/rollback, and keyboard dialog behavior. Full frontend suite: 20 tests passed. |
| Frontend error and accessibility improvements | IMPLEMENTED / PASS (automated) | API sections fail independently; unavailable counts do not display as real zeroes; retry and status/alert messages are available. Dialog focus is initialized, trapped, restored, and Escape closes it. Inputs have labels; generated answers are editable and saved explicitly; citations are exposed as a named list; dashboard text contrast and keyboard focus indicators were strengthened. Browser/screen-reader verification remains NOT TESTED. |
| Responsive behavior | IMPLEMENTED / NOT TESTED | Responsive CSS has desktop/tablet/mobile breakpoints and wrapping layouts. Component tests run under jsdom, which does not calculate layout; no actual viewport/device rendering was possible because local browser use is disabled. |
| Resume path safety and logging | PASS (unit/source) | Added tests for traversal rejection on original/version downloads and successful in-root read. Parser logging no longer emits worker response bodies or exception messages. Full suite is 63/63. Running API image was not rebuilt/restarted for this source patch. |
| Backend full tests/build | PASS | `mvn test`: 63 passed, 0 failures, 0 errors, 0 skipped. `mvn -DskipTests package`: passed. |
| Frontend full tests/build | PASS | `npm test -- --run`: 20 passed in 4 files. `npm run build`: passed. |
| Extension full tests/build | PASS | `npm test -- --run`: 20 passed. `npm run build`: passed. |
| Compose configuration | PASS | `docker compose config --quiet` passed. No service restart was requested or performed. |
| Runtime/API check | BLOCKED | At the runtime check, all five ApplyPilot containers were stopped with exit code 255 and no reported container error; the API refused connections. They had all exited at approximately 2026-11-03 18:02 local time. No restart was attempted. The three named PostgreSQL/Redis/resume volumes remain present. |
| Flyway current history/API integration | NOT TESTED THIS PASS | Runtime PostgreSQL was stopped, so this pass could not re-query Flyway history or repeat authenticated HTTP flows. V10/V11 and Phase 4 API persistence are PASS in the previous integration section/report. |
| Dependency audit | FAIL / NEEDS REMEDIATION | `npm audit` reports 6 development-tree findings (3 moderate, 1 high, 2 critical) in test/build tooling. `npm audit --omit=dev` reports zero production dependency findings. No automatic major-version update was applied. See `PHASE5_READINESS_AUDIT.md`. |
| Phase 3 manual Chrome checks | NOT TESTED | No Chrome profile or desktop controls were used. Popup, auth/session, real ATS behavior, and actual attachment remain unverified. |
| Live Ollama generation | NOT TESTED | No Ollama health or generation test was run; AI remains optional and its disabled fallback is covered by tests. |

Phase 4 remains **IMPLEMENTED / IN PROGRESS**. Automated dashboard flows and prior live PostgreSQL integration passed, but authenticated visual/device accessibility checks and live Ollama generation were not verified. (Runtime and Phase 5 status at this point in the historical report; superseded by the continuation results below.)

## Phase 5 security and runtime continuation (2026-11-03)

| Area | Result | Evidence |
|---|---|---|
| Runtime recovery and state inspection | PASS | Inspected container state and redacted log signatures before starting existing services. All five containers had exited simultaneously with code 255; no OOM/fatal DB signature was present, and PostgreSQL log showed clean shutdown. A shared container stop window suggests (but does not prove) Docker engine interruption. Started the existing services without volume removal/reset. |
| PostgreSQL backup | PASS (archive validation) | Created `C:\Users\hp\AppData\Local\ApplyPilot\backups\applypilot-pre-phase5-20261103-182146.dump` before rebuilding API/web; `pg_restore --list` succeeded and copied archive SHA-256 matched. No restore drill was performed. |
| Existing data, volumes, Flyway | PASS | API validated 11 migrations and reported schema up to date; database reports V11 success. Aggregate counts remained users 40, saved jobs 109, resumes 20, applications 6. PostgreSQL, Redis, and resume volumes are present; resume files are present in the mounted directory. No migration or data reset was performed. |
| Local Compose health | PASS / PARTIAL | PostgreSQL `pg_isready`, Redis PONG, worker `/health`, web HTTP 200, and protected API unauthenticated response 401 passed. API has no configured healthcheck; `/actuator/health` returned generic 500 and is NOT a valid readiness probe. |
| API rate limiting | PASS (automated + runtime) | Four new unit tests pass. Runtime POSTs to the limited import route returned 401 while below threshold, then 429 with `Retry-After: 60` after 30 attempts. Keys hash direct `remoteAddr`; forwarding headers are ignored. Limits configurable; Redis outage currently fails open (risk remains). |
| CSP/security headers | PASS (runtime header check) | Rebuilt web returned CSP, `nosniff`, frame denial, and strict referrer policy. CSP permits inline styles for chart sizing and currently allows only local API origin in `connect-src`. Real browser CSP behavior remains NOT TESTED. |
| Frontend dependency audit | PASS | Upgraded Vitest from 2.1.9 to 5.1.0. Frontend `npm audit`: zero findings (including dev); production audit: zero. Extension audit: zero. Full frontend suite: 20 passed; production build passed; rebuilt web image installed with zero audit findings. |
| Backend regression | PASS | `mvn test`: 67 passed, 0 failures, 0 errors, 0 skipped (previous 63 plus four rate-limit tests). Backend container built successfully. |
| Extension regression/build | PASS | Extension suite: 20 passed; production build passed. No Chrome profile was changed. |
| API/web image activation and Compose network changes | PASS | Rebuilt API and web; recreated PostgreSQL, Redis and worker containers to apply loopback-only DB/cache bindings and remove the worker's host port. All services are running/healthy; web returned 200 and API protected route returned 401. The same PostgreSQL/Redis/resume volumes remain attached, Flyway V11 and aggregate record counts are unchanged. |
| Authenticated Phase 4 API dashboard workflow | NOT TESTED THIS PASS | Prior live DB-backed checks remain documented above; this continuation used anonymous smoke checks and did not access candidate content. |
| npm security posture | PASS for frontend/extension | At this earlier checkpoint frontend and extension audits were zero; backend scan status is superseded by the November 4 Trivy result below. |
| Visual/authenticated browser checks | NOT TESTED | No browser control/profile changes were performed. Phase 3 popup/auth/ATS/attachment and Phase 4 visual/assistive technology checks remain unverified. |
| Live Ollama generation | NOT TESTED | No provider/model setup was attempted. AI remains optional. |

At this earlier checkpoint, Phase 5 security work was **IMPLEMENTED / IN PROGRESS**. The initial token, rate limiter, health, and restore gaps listed in prior text were subsequently addressed and tested; the dependency scan is recorded below. Remaining readiness gaps are summarized in the latest continuation. ApplyPilot is not production-ready. See `SECURITY.md`, `DEPLOYMENT.md`, and `PHASE5_READINESS_AUDIT.md`.

## Phase 5 E2E, performance, recovery, and restore continuation (2026-11-03)

This continuation supersedes earlier Phase 5 gap statements above for browser E2E, Redis failure behavior, health checks, and restore-drill status.

All mutating tests below ran against `applypilot-e2e`, an isolated Compose project with its own `applypilot_e2e` PostgreSQL database and separate PostgreSQL, Redis, and resume volumes. Only synthetic `example.test` accounts and documents were used. The primary ApplyPilot DB/volumes and existing Chrome profile were not changed.

| Area | Result | Actual evidence |
|---|---|---|
| Authenticated E2E | PASS | Playwright: 6/6. Verified `/api/health` and same-origin CSP (including Google Fonts declarations, with no browser CSP violations); authenticated Applications view at 390px, 768px, and 1280px without horizontal overflow; registration/profile, tab-scoped token storage, refresh rotation/replay rejection, expired token recovery/logout; public Greenhouse job URL import and repeat-import dedup; synthetic resume upload, correction/version 2, verified skill, missing skill and UNKNOWN eligibility, bulk drafts/consolidated review, exact resume IDs/version 2, and cross-user denial; application tracking/status, follow-up completion, editable interview answer, notification preferences/read state, and AI-disabled response 503. No employer submissions. |
| E2E-discovered product fix | PASS | Consolidated review crashed when bundles arrived after an empty initial render. Added safe draft state synchronization and render fallback; the full browser flow passed after the fix. |
| Synthetic performance | PASS | Local Compose, 250 newly created synthetic jobs; 10–20 sequential samples per API: login p50/p95 285.08/302.59 ms; profile GET 9.37/10.31 ms; resume metadata GET 8.59/11.36 ms; job list 22.74/28.13 ms; matching 15.25/19.44 ms; 25-job bulk prepare 317.06 ms; 25-application dashboard 10.29/11.69 ms; dashboard `GROUP BY status` EXPLAIN ANALYZE 0.168 ms execution. 250 batched inserts took 1.09 s (~228.76 inserts/s). These are sequential/local observations, not concurrent capacity or production guarantees. |
| Redis failure | PASS | Stopped isolated Redis; authentication failed closed with HTTP 503 in 2.03 s. Added 2-second Redis connection/command bounds and AI draft rate limits; missing/unavailable limiter response includes `Retry-After: 5`. |
| PostgreSQL failure/readiness | PASS | Stopped isolated PostgreSQL; `/api/health` returned HTTP 503 in 3.02 s. Checks now run concurrently with a bounded response. Database was restarted and readiness returned to HTTP 200. |
| Document worker failure | PASS | Stopped isolated worker; uploading a synthetic PDF returned HTTP 201 and metadata remained listable. Readiness returned HTTP 503. After worker/API restart, uploaded resume metadata remained available. Parser client now has connect and request timeouts. |
| API restart persistence | PASS | Recovery script restarted only the isolated API after upload; authenticated `GET /resumes` returned HTTP 200 with the same synthetic file metadata. |
| Isolated restore drill | PASS | Restored `applypilot-pre-phase5-20261103-182146.dump` into separate PostgreSQL volume `applypilot-restore-drill-data`. Restored Flyway version 11; users 40, saved jobs 109, resumes 20, applications 6. Four non-empty answer snapshots; all four application resume references resolve to the exact resume versions. 23 resume-version metadata rows present. Resume binaries are not in this database backup and were not restored. Primary data untouched. |
| Dependency audits (at that time) | BLOCKED | Frontend/extension `npm audit`: 0 findings. OWASP Dependency-Check did not finish the NVD update; this historical result is superseded by the completed Trivy audit below. |
| Full regression | PASS | Backend `mvn test`: 68 passed, 0 failures/errors/skips; backend `mvn -DskipTests package`: PASS. Frontend: 20 passed; production build PASS. Extension: 20 passed; production build PASS. Compose config validation passed for primary, E2E, and restore files. |
| NOT TESTED | NOT TESTED | Forced network timeout/client abort; API restart during an in-flight write; sustained high-concurrency load; interrupted parser after partial processing; full resume-file-volume restore; real Chrome extension popup/auth/live ATS/file attachment; pixel-accurate visual and assistive-technology review; live Ollama generation; production deployment/penetration test. |

At this report's original date, the backend dependency scan was outstanding. The November 4 continuation below supersedes that status. Phase 5 remains **IN PROGRESS**; ApplyPilot is **not production-ready**. Phase 3 Chrome checks remain **NOT TESTED**; Phase 2 live Ollama generation remains **NOT TESTED**.

## Phase 5 backend dependency security continuation (2026-11-04)

- **PASS:** OWASP Dependency-Check was attempted, but the NVD data update did not complete without a configured NVD API key, so it generated no report. No key was found, exposed, or stored. The supported alternative Trivy **0.76.1** completed its database update and scan.
- **PASS:** Maven CycloneDX **2.9.1** generated a CycloneDX 1.6 SBOM including test dependencies; it contains **122 components**. Trivy scanned the SBOM and produced a full JSON report under ignored `security-reports/`. Final unfiltered report: **2 Critical by Trivy, 0 High, 0 Medium, 0 Low**. Both are transitive `spring-webmvc` 6.2.19 findings: CVE-2026-47884 and CVE-2026-47890. The Spring vendor rates CVE-2026-47890 Low; the scanner's aggregate severity is conservatively retained in the report.
- **PASS:** Updated Spring Boot **3.4.5 → 3.5.16**, preserving Java 21, and patched compatible managed dependencies: Jackson **2.21.7**, Log4j **2.25.5**, Netty **4.1.139.Final**, PostgreSQL JDBC **42.7.12**, and Tomcat **10.1.61**. These updates removed the other scanner findings. Maven `verify`: **68 tests passed**, no failures/errors/skips, package produced.
- **ACCEPTED RISK / IMPLEMENTED:** Source review found no XsltView/catch-all view-rendering path required by CVE-2026-47884 and no SSE view-fragment endpoint required by CVE-2026-47890. No safe free Spring Boot 3.x patch was identified; Spring lists 6.2.20 as Enterprise Support only, while the scanner's open fixed version is 7.0.9. The two narrow `.trivyignore` policy exceptions expire **2027-02-01**; the unfiltered report continues to include both findings. Other HIGH/CRITICAL findings fail the CI scan policy.
- **IMPLEMENTED:** Added GitHub Actions workflow to test the backend, generate the complete SBOM, install checksum-verified Trivy **0.76.1**, publish JSON reports, and enforce the documented severity policy. No API key or paid scanner is required.
- **NOT TESTED:** The hosted GitHub Actions workflow was not triggered. Its scan and policy commands passed locally; hosted artifact upload was not exercised.
- **PASS:** Frontend tests **20/20**, production build; extension tests **20/20**, production build; `docker compose config --quiet`; existing API readiness **HTTP 200** and web **HTTP 200**. Existing PostgreSQL, Redis, and resume volumes remain present. No database restart, migration, write, or volume operation occurred.
- **BLOCKED at final recheck:** Docker Engine became unreachable and API/web ports stopped responding. No restart was attempted; live service health and database counts cannot be re-queried at this time. The observed volume names remain the last available volume check.
- **NOT TESTED:** Primary database row counts were not re-queried during this dependency audit; no DB operation was performed.
- **NOT TESTED:** The running Compose API was not rebuilt/restarted, so its HTTP response reflects the existing image, not the newly upgraded Maven dependency set. The updated code was compiled, tested, and packaged locally. Authenticated live API workflows were not repeated in this dependency-only pass. Chrome popup/auth/ATS/attachment and live Ollama remain **NOT TESTED**.
- Phase 5 remains **IN PROGRESS** and ApplyPilot is **not production-ready**. Full document-volume recovery, penetration testing, deployment readiness, and the accepted Spring dependency risks remain open.
- Detailed analysis: [BACKEND_DEPENDENCY_AUDIT.md](BACKEND_DEPENDENCY_AUDIT.md). Full local scanner outputs are in the Git-ignored `security-reports/` directory.

## Phase 1 exit status

Phase 1 is **PASS / COMPLETED** for the implemented product flow: profile and resume flows and the backend regression suite are verified (49 tests total). The configured-sender reset flow is tested with a test mail sender. Actual external email delivery remains **BLOCKED** by absent SMTP credentials; the unconfigured case is controlled and documented.

## Phase 2 exit status

Phase 2 remains **IMPLEMENTED / IN PROGRESS**. Live Greenhouse job URL and public RSS imports, repeated-import deduplication, source/retrieval persistence, API-restart persistence, and ownership checks are **PASS**. Latest backend regression is **PASS** (55 tests, 0 failures/errors); frontend suite/build are **PASS** (7 tests and production build); extension suite/build are **PASS** (19 tests and extension build). Ollama configuration is **IMPLEMENTED** with `qwen2.5:3b` as the default model and AI disabled by default. Adapter/API fallback and safety tests are **PASS**, but local health and live answer generation are **BLOCKED / NOT TESTED** because the Ollama CLI/service/model are absent; none was installed or downloaded. The exact Windows install and model-pull commands are documented in `AI_SETUP.md`. Restricted-platform scraping is not implemented or claimed. Phase 3 proceeds under the user's explicit continuation request while this Phase 2 limitation remains open.

## Phase 3 continuation status

Phase 3 remains **IMPLEMENTED / IN PROGRESS**. V9 migration and bulk API are **PASS** in the running app. Live API checks passed for create, detail/list, answer/note edits, approval gating, READY, duplicate rejection, ownership, cancellation, retry, and post-restart persistence. Backend suite at that verification point was **55/55 PASS**, frontend suite **7/7 PASS**, extension suite **20/20 PASS**, and requested builds passed. Existing data volumes remain intact. Exact-version API download and automated DOM attachment simulation are **PASS**; actual Chrome attachment is **NOT TESTED**. Chrome popup, auth/session, extension API connection, and live ATS behavior remain **NOT TESTED**; manual steps are in `extension/README.md`. Phase 2's independent Ollama live-generation blocker remains documented. At that verification point, Phase 4 had not started.

# Authentication smoke test (2026-11-05)

- **PASS:** Source inspection confirmed `POST /api/auth/login` accepts JSON `{email,password}` and returns access/refresh tokens; the security configuration permits the auth route and requires bearer authentication for `/api/profile`.
- **PASS:** Authenticated the synthetic account `readiness_a7d85ddb33@example.test`. Actual request result: `POST http://localhost:8081/api/auth/login` → **HTTP 200**; access token and refresh token were returned, and the response email matched the synthetic account. Password and token values were not printed or recorded.
- **PASS:** Used the returned access token as a Bearer token for `GET http://localhost:8081/api/profile` → **HTTP 200** with a JSON profile response. No profile data was modified.
- **NOT TESTED:** No other API endpoints or workflows were called in this smoke test.

## Resume-only smoke test (2026-11-05)

- **PASS — IMPLEMENTATION INSPECTED:** `ResumeController` exposes authenticated `GET /api/resumes`, `GET /api/resumes/{id}/download`, and version download routes. `SecurityConfig` requires authentication for non-public routes. Listing is scoped through `findAllByUserIdOrderByCreatedAtDesc(owner)`; download and version access use `findByIdAndUserId(id, owner)` and return 404 when the owner-scoped lookup fails. `ResumeDto` includes ID, filename, SHA-256, size, and creation time. Existing integration coverage includes unauthenticated listing and storage-boundary/download-path tests.
- **PASS:** Authenticated `GET http://localhost:8081/api/resumes` as the designated synthetic account returned **HTTP 200** and an empty list (`count=0`). The request used the account’s bearer session; no token or password was recorded.
- **BLOCKED:** Download and file-integrity verification were not possible because the synthetic account has no resume in its authenticated list. No other account’s resume was accessed. Smallest safe unblock: create an isolated synthetic resume for this account, then rerun its download/signature check.
- **PASS — ISOLATED OWNERSHIP GUARD:** Authenticated `GET /api/resumes/{random-unassigned-UUID}/download` returned **HTTP 404**. The ID was generated for this request and was not taken from any other user or record; no resume data was returned.
- **NOT TESTED:** Cross-user access against an existing resume ID was not attempted, to avoid referencing another user’s data. No upload, replacement, deletion, profile change, service restart, or database/configuration change occurred.

## Synthetic resume upload workflow (2026-11-05)

- **PASS — IMPLEMENTATION INSPECTED:** `POST /api/resumes` accepts `multipart/form-data` with a required `file` part. `ResumeService` accepts `.pdf` and `.docx` up to 8 MiB and checks the file signature (`%PDF-` for PDF; `PK` for DOCX). It stores an owner-scoped resume row and version 1, then calls the document worker at `/v1/resumes/parse-raw`. Parsing exceptions are handled without failing the upload response, so parsing was checked separately through the version endpoint and database.
- **PASS — SYNTHETIC UPLOAD:** Uploaded a 704-byte, fictional-only PDF as the synthetic account using `POST http://localhost:8081/api/resumes` (`file` multipart part). Result: **HTTP 201**; returned resume ID `91d1c8e8-3bbf-4676-bbf7-0aa28593f541`; returned size and SHA-256 matched the local test PDF.
- **PASS — DATABASE RECORD:** Read-only query `SELECT id, original_filename, size_bytes, sha256 FROM resumes WHERE id='91d1c8e8-3bbf-4676-bbf7-0aa28593f541'` returned the uploaded row, size `704`, and SHA-256 `bc6d2cbbf72be8da28f30583b61d317f4982d6a7dc0661547b54db35e3ca20a5`. The account's `GET /api/resumes` returned **HTTP 200** and included this ID.
- **PASS — DOCUMENT WORKER PARSING:** Authenticated `GET /api/resumes/91d1c8e8-3bbf-4676-bbf7-0aa28593f541/versions` returned **HTTP 200**, version 1 with extracted text present. Read-only `resume_versions` query reported `length(extracted_text)=101` and structured data present.
- **PASS — DOWNLOAD INTEGRITY:** Authenticated `GET /api/resumes/91d1c8e8-3bbf-4676-bbf7-0aa28593f541/download` returned **HTTP 200**, 704 bytes, `%PDF-` signature, and SHA-256 identical to the original test PDF (`bc6d2cbbf72be8da28f30583b61d317f4982d6a7dc0661547b54db35e3ca20a5`).
- **PASS — INVALID ID:** Authenticated download request for a newly generated, unassigned UUID returned **HTTP 404**.
- **FAIL — INITIAL TEST FIXTURE PARSE:** An earlier 654-byte synthetic PDF attempt had only a PDF header signature; upload returned **HTTP 201**, but the document worker logged **HTTP 422** and version 1 had no extracted text. This exposed that parsing failure does not fail the upload endpoint. The corrected 704-byte PDF above was subsequently uploaded and parsed successfully. Both records were created only under the synthetic account; neither was replaced or deleted.
- No services were rebuilt or restarted. No real candidate data or existing resume files were changed. Credentials and tokens were not recorded.

## Synthetic job discovery, details, matching, eligibility (2026-11-05)

- **PASS — IMPLEMENTATION INSPECTED:** `GET /api/jobs` lists only the authenticated owner's saved jobs; `GET /api/jobs/{id}` returns owner-scoped details; `GET /api/jobs/{id}/match` returns `score`, `matchingRequirements`, `missingRequirements`, `partialMatches`, `eligibilityStatus`, and reasons. Matching draws candidate tokens from verified skill records, work/project records, profile preferences, and latest resume extracted text. Eligibility compares an explicit graduation-year range only when a profile graduation year is available; other or unverified criteria remain `UNKNOWN`.
- **PASS — AVAILABLE JOBS:** Authenticated `GET http://localhost:8081/api/jobs` returned **HTTP 200** with an empty list for the synthetic account before test-fixture creation. After cleanup, a raw authenticated GET again returned **HTTP 200** with body `[]`.
- **PASS — MATCH FIXTURE WORKFLOW:** To exercise detail/match with no saved job available, created one temporary synthetic-only job using `POST /api/jobs` (**HTTP 201**), then verified authenticated `GET /api/jobs` (**HTTP 200**, fixture present) and `GET /api/jobs/2198abe8-38c1-4325-8c10-869fd1483e81` (**HTTP 200**). The fixture required Java, PostgreSQL, and Python, preferred Kubernetes, and specified a graduation-year range. No real job or candidate record was changed.
- **PASS — EXPLAINABLE MATCH:** Authenticated `GET /api/jobs/2198abe8-38c1-4325-8c10-869fd1483e81/match` returned **HTTP 200**. Against the latest synthetic resume (version 1; extracted Java and PostgreSQL text), `matchingRequirements` contained Java and PostgreSQL, `missingRequirements` contained Python, and `eligibilityStatus` was `UNKNOWN` with one reason because no graduation year is present in the synthetic profile. No candidate skills or eligibility facts were added.
- **PASS — INVALID JOB ID:** Authenticated `GET /api/jobs/{random-unassigned-UUID}` returned **HTTP 404** for a newly generated ID.
- **PASS — TEST FIXTURE CLEANUP:** Deleted only the temporary synthetic job created for this check; response **HTTP 204**. Final job listing is empty (**HTTP 200**, `[]`).
- No services were rebuilt or restarted. No real user data was modified.

## Synthetic dashboard and application tracking smoke test (2026-11-05)

- **PASS — IMPLEMENTATION INSPECTED:** Authenticated routes are `GET /api/applications/dashboard`, `GET /api/applications`, `POST /api/applications`, and `PATCH /api/applications/{id}`. Creation requires an owned `jobId`; supplying an owned `bundleId` copies its exact `resumeId`, `resumeVersionNumber`, and application-answer JSON snapshot. `APPLIED` is rejected unless the candidate explicitly confirms it. No application `GET /{id}` or application delete route is implemented; application records are retrievable through the list endpoint.
- **PASS — DASHBOARD:** `GET http://localhost:8081/api/applications/dashboard` returned **HTTP 200**: total `0`, empty status distribution, interviews/offers/rejections `0`, response and interview rates `0`, and empty weekly/monthly activity arrays.
- **PASS — APPLICATION LIST / METRIC CONSISTENCY:** `GET http://localhost:8081/api/applications` returned **HTTP 200** with `0` records, consistent with dashboard total `0`. `GET /api/jobs` and `GET /api/bundles` each returned **HTTP 200** with empty lists for this account.
- **BLOCKED — CREATE / SNAPSHOT / STATUS TRANSITION:** No application was created. The required synthetic saved job is absent, and there is no preparation bundle; the application endpoint requires an owned job, while testing exact resume/version and answer-snapshot preservation requires a bundle linked to that job. The latest synthetic resume (version 1) exists, but cannot satisfy the missing job/bundle prerequisite alone. The smallest safe unblock is to provide or authorize creation of a temporary synthetic job and bundle for this account.
- **NOT TESTED:** Application details-by-ID is unavailable as a GET route; status transition and answer-snapshot persistence could not be tested without an application. No `APPLIED` status was requested or set. Application cleanup was not applicable because no temporary application was created; source inspection confirms there is no application delete endpoint.
- No records were created or modified; no services were rebuilt or restarted.

## Authorized synthetic application tracking workflow (2026-11-05)

- **PASS — BASELINE:** Before writes, authenticated `GET /api/jobs`, `/api/applications`, and `/api/bundles` each returned **HTTP 200** with empty lists; dashboard returned **HTTP 200**, total `0`. Existing synthetic resume `91d1c8e8-3bbf-4676-bbf7-0aa28593f541`, version `1`, was present. No pre-existing synthetic jobs, applications, or bundles were touched.
- **PASS — JOB:** Created fictional job using `POST /api/jobs` → **HTTP 201**, ID `460ae9ba-ed34-40e7-874d-d26239cdc3f9` (`Synthetic Application Tracking QA`, Example Test Organization).
- **PASS — PREPARATION BUNDLE:** Created using `POST /api/bundles` → **HTTP 201**, ID `a0580f06-ea9e-4836-9128-3f01b63fd372`. Response had the exact synthetic resume ID above, version `1`, and one test answer: “The synthetic resume text includes Java and PostgreSQL.”
- **PASS — APPLICATION CREATE / SNAPSHOT:** Created through `POST /api/applications` with the owned job and bundle, status `SAVED` → **HTTP 201**, ID `9e7e2a59-290e-4dc4-b4f7-e372b1da12d9`. Response preserved the expected resume ID and version `1`; `answer_snapshot` contained the one bundle answer. The service serialized the PostgreSQL JSONB value as a `{type, value}` wrapper in the response, so exact structural equality of the list-route snapshot was not independently confirmed.
- **PASS — LIST / DASHBOARD:** `GET /api/applications` returned **HTTP 200**, one record, including the created application. `PATCH /api/applications/9e7e2a59-290e-4dc4-b4f7-e372b1da12d9` with status `PREPARING` returned **HTTP 200**. Subsequent dashboard GET returned **HTTP 200**, total `1`, `PREPARING=1`, weekly activity count `1`, monthly activity count `1`; no `APPLIED` status was set.
- **PASS — CAPABILITY INSPECTION:** Source has no application detail-by-ID GET route and no application DELETE route. The application list returns application details. Bundle DELETE exists; however, deleting it would only null the application's bundle reference (`ON DELETE SET NULL`), and the application still blocks deletion of its job (`ON DELETE RESTRICT`).
- **BLOCKED — CLEANUP / DATABASE SNAPSHOT RECHECK:** Cleanup could not be completed safely through supported APIs because there is no application delete route. At the time of the final read-only DB verification, `docker compose exec -T postgres ...` returned `service "postgres" is not running`; `GET http://localhost:8081/api/health` failed with connection refused. No service was restarted and no direct SQL writes were attempted. Exact answer-snapshot persistence could not be independently rechecked directly in PostgreSQL for the same reason.
- **SYNTHETIC RECORDS LEFT IN PLACE (identify for later cleanup):** job `460ae9ba-ed34-40e7-874d-d26239cdc3f9`; bundle `a0580f06-ea9e-4836-9128-3f01b63fd372`; application `9e7e2a59-290e-4dc4-b4f7-e372b1da12d9` (status `PREPARING`). All belong only to `readiness_a7d85ddb33@example.test`; resume `91d1c8e8-3bbf-4676-bbf7-0aa28593f541` was not modified.
- **NOT TESTED:** Exact database-level answer snapshot comparison after application creation; application deletion/cleanup; post-cleanup dashboard/list verification. No external employer application was submitted. No pre-existing user records were altered.

## Certification Vault enhancement (2026-11-05)

- **IMPLEMENTED (source):** Reused `certifications`; added V12 additive migration, candidate-owned metadata API, private PDF attachments, signature/EOF/size/hash validation, scanner hook, expiry states, configurable deduplicated reminders, candidate-provided links, and resume/bundle snapshot integration with candidate approval. Archive retains records and files.
- **PASS:** `mvn -q -DskipTests compile` completed successfully before test adjustments.
- **PASS:** `mvn -q test` completed; Surefire reports **76 tests, 0 failures, 0 errors, 0 skipped**, including 5 certification rules/service tests.
- **PASS:** `npm test -- --run` completed; **5 test files, 24 tests passed**. The initial run found an assertion issue (two links correctly show `(candidate-provided)`); the assertion was corrected and the rerun passed.
- **PASS (implementation compile):** `mvn -q -DskipTests compile` completed successfully.
- **BLOCKED:** Primary PostgreSQL V12 migration and live API checks were not run; no primary DB restart or migration was authorized. Source-level tests do not prove PostgreSQL migration execution.
- **NOT TESTED:** Malware scanning (hook not configured), external issuer verification/Credly API, live cross-user file access, reminders in PostgreSQL, and browser visual/accessibility walkthrough.
- The product remains in its existing phase statuses; this feature does not change Phase 3 Chrome (`NOT TESTED`) or Phase 2 live Ollama (`NOT TESTED`) status.
- **PASS:** Final frontend production build completed successfully after correcting the mobile CSS media rule; 1,705 modules transformed and no CSS warning remained.

## Production-completion continuation (2026-11-06)

All tests below used the dedicated `applypilot-e2e` PostgreSQL/Redis/resume volumes and synthetic accounts/data unless explicitly labeled otherwise. The primary ApplyPilot database and volumes were not mounted, restarted, migrated, or modified.

### Runtime and migration

- **PASS:** Rebuilt the isolated API from current source (Spring Boot 3.5.16) and worker from current source. API, web, PostgreSQL, Redis, and worker were healthy. `GET /api/health` returned 200; the web root returned 200. The API log validated all 12 migrations and reported Flyway V12 current in `applypilot_e2e`.
- **PASS:** Production Compose configuration parsed with synthetic placeholder values and empty temporary secret files. The GitHub Actions workflow YAML parsed; image publishing explicitly depends on the security job.
- **NOT TESTED:** GitHub-hosted CI execution/artifact publication and public production deployment.

### Authenticated browser and feature verification

- **PASS:** `cd frontend; npm run test:e2e` — **7 passed** (45.6 s on final run). Scenarios covered readiness/CSP, 390/768/1280px overflow, registration/login/session refresh-expiry-logout/profile, permitted Greenhouse import/deduplication, synthetic resume upload/correction/matching/bulk preparation/ownership, application tracking/follow-up/interview/notification, and Certification Vault metadata/upload/download/ownership. No employer submission was attempted.
- **PASS:** Certification E2E created a synthetic record (201), duplicate returned 409, invalid date returned 400, private PDF upload returned 200, metadata was owner-scoped, other-user metadata and download returned 404, and download SHA-256 matched the response integrity header; `%PDF-` signature and `%%EOF` were present. The UI displayed the saved record and candidate-provided links. Scanner status was `NOT_CONFIGURED`.
- **PASS:** Live local Ollama test. `GET http://127.0.0.1:11434/api/tags` returned HTTP 200 and listed `qwen2.5:3b`. A temporary current-code API process used the isolated E2E database and local Ollama; a fictional resume was exported to PDF (worker 200), uploaded/parsed (API 201), and version 1 contained the exact evidence excerpt. `POST /api/answer-library/draft` returned 200, one citation pointing to that resume ID/version, and the synthetic answer: “I built a small data dashboard using Python and PostgreSQL.” Empty evidence returned 400; an unsupported team/tenure prompt returned controlled 422. AI remains disabled by default in the normal stack. No model was downloaded. Temporary API/worker processes and local temp file storage were stopped/removed; synthetic account/resume rows remain only in the isolated E2E database.

### Recovery and performance

- **PASS:** `cd frontend; npm run test:recovery` — **7/7 checks passed against the rebuilt worker** after raising the script's bounded cold-start wait from 45 to 90 seconds and making it print partial results on failure. The first attempt failed only because the old 45-second wait expired during a cold API start; the process subsequently became healthy. Final rerun: Redis-down auth 503 in 2076 ms; PostgreSQL-down readiness 503 in 3134 ms; worker-down resume upload 201 and resume listing 200; readiness 503 during worker outage; synthetic resume metadata remained available after API restart.
- **PASS (measured, isolated synthetic dataset):** `cd frontend; npm run test:perf`, 250 jobs. Login 10 samples p50/p95 831.80/1397.88 ms (1.03 req/s); profile 20 samples 32.40/53.62 ms; resume metadata 20 samples 45.10/77.53 ms; job discovery 250 records 15 samples 148.40/303.30 ms; matching 20 samples 44.91/65.87 ms; 25-job bulk preparation 1423.11 ms (201); dashboard with 25 applications 15 samples 39.00/50.61 ms; aggregation SQL planning/execution 2.933/0.329 ms. Sequential local test figures only; no production capacity claim. Synthetic performance records remain in the isolated E2E volume.
- **NOT TESTED:** Sustained concurrency, production-like dataset/host, full paired database-plus-resume-volume restore, forced network partitions, and in-flight API write interruption.

### Current regression and security scans

- **PASS:** `backend; mvn -B test` — **77 tests, 0 failures, 0 errors, 0 skipped** (Spring Boot 3.5.16, Java 21).
- **PASS:** `frontend; npm test -- --run` — **5 files / 24 tests**; `npm run build` passed (1705 modules transformed).
- **PASS:** `extension; npm test -- --run` — **20 tests**; `npm run build` passed.
- **PASS:** Worker tests ran inside a network-disabled, read-only container using the updated requirements — **4 tests, OK**. Current worker Docker image built successfully and passed `/health`.
- **PASS:** `npm audit --audit-level=high` returned 0 findings for frontend and extension. Initial `pip-audit --strict` found 26 advisories in `python-multipart 0.0.20` and transitive `starlette 0.46.2`. Updated pins to FastAPI 0.162.0, Starlette 1.10.0, and python-multipart 0.0.33; worker tests passed and the complete current requirements scan returned no known vulnerabilities. JSON report: ignored `security-reports/worker-pip-audit.json`.
- **PASS / ACCEPTED RISK:** Maven Trivy's latest existing full 122-component SBOM report contains 2 Critical findings (CVE-2026-47884 and CVE-2026-47890 in Spring MVC 6.2.19), 0 High, 0 Medium, and 0 Low. They are documented with path rationale and expiry 2027-02-01; no zero-vulnerability claim is made. A new Maven dependency version was not introduced in this continuation.
- **IMPLEMENTED / NOT TESTED:** The release workflow now runs npm audits, pip-audit, Maven Trivy policy, full test suites, and isolated E2E/performance/recovery before publishing. Local YAML parse passed; hosted GitHub Actions run remains NOT TESTED.

### Remaining launch gates

- **BLOCKED:** Production deployment needs an approved hosting provider/account, DNS/domain/firewall, immutable Caddy/PostgreSQL/Redis digests, private secrets, SMTP relay, encrypted off-host backup destination, monitoring/alert contact, and authorized release/migration window.
- **BLOCKED:** Primary PostgreSQL remains V11. V12 passed only in the isolated E2E database; apply to primary only after a fresh validated paired backup and authorized maintenance window.
- **NOT TESTED:** Control-by-control OWASP ASVS 5.0 review, independent penetration test, full paired restore, malware scanner integration, production load, hosted CI artifacts, real Chrome popup/auth/ATS/attachment, screen-reader evaluation, and external SMTP delivery.
- Phase 3 remains **IN PROGRESS** with real Chrome/ATS checks **NOT TESTED**. Phase 5 remains **IN PROGRESS**; ApplyPilot is **NOT production-ready**.

## Chat-first workspace and V13 isolated integration — 2026-12-03

- **PASS — automated regressions:** `mvn -B test`: 79 tests passed, no failures/errors/skips. `npm test -- --run`: 6 files, 23 tests passed. `npm run build`: passed. `npm ci`: 0 reported vulnerabilities. `extension npm test -- --run`: 20 passed; `extension npm run build`: passed.
- **PASS — isolated database migration:** Built API/worker from current source and started a separately named Compose project on API port 28081 with uniquely named `applypilot-chat-validation-*` volumes. All service health checks passed; API health endpoint HTTP 200; Flyway validated 13 migrations and current version was 13. Primary `applypilot_*` volumes were not mounted or modified.
- **PASS — live API:** Synthetic account registration HTTP 201; authenticated `POST /api/conversations` HTTP 201; `POST /api/conversations/{id}/messages` HTTP 200. Asking `List my resumes` executed and recorded `list_resumes` with SUCCEEDED status. Owner GET detail HTTP 200 returned 2 messages and 1 tool execution. A second synthetic account's GET of that conversation returned 404. `/api/health` HTTP 200.
- **PASS — restart persistence evidence:** API container restarted successfully. Database query afterward returned Flyway V13 and persisted synthetic chat/user/message/tool rows. This disposable validation DB contains synthetic accounts and is separate from primary data.
- **PASS — source/test hygiene:** `git diff --check` passes after removing the identified trailing whitespace.
- **NOT TESTED:** Gemini inference/streaming, public HTTPS deployment, primary V13 activation, manual Chrome/ATS extension, full mission 30-step end-to-end acceptance. These were not inferred from unit tests.
- **BLOCKED:** Gemini candidate-data generation pending an acceptable data-handling basis and secure key configuration; public deployment pending host/domain/secrets/approval.
# Chat-first implementation continuation — 2026-12-03

## Focused results

- **PASS — Gemini adapter / privacy tests:** `mvn -B "-Dtest=GeminiChatProviderTest,AuthIsolationTest" test` — latest run 33 tests passed, 0 failures/errors/skips. Includes synthetic-domain enforcement, common sensitive-label detection, provider quota/malformed/timeout handling, recent-context screening, authenticated SSE, action idempotency/ownership, and local tool coverage.
- **PASS — frontend focused suite:** `npm test -- --run src/ui/ChatWorkspace.test.tsx` — latest run 13 tests passed. Covers persistent chat read flow, error recovery, private resume/certificate upload and retry, confirmation-gated Greenhouse routing, profile edit confirmation, explicit import/bundle confirmation, explainable match/eligibility, exact-version history download, and evidence-based answer editing with local-AI-unavailable fallback.
- **PASS — full frontend suite:** `npm test -- --run` — latest run 6 test files, 34 passed, 0 failures.
- **PASS — frontend build:** `npm run build` — latest TypeScript and Vite production build passed (1707 modules; JS bundle 424.05 kB before gzip).
- **PASS — extension regression:** `npm test -- --run` — 21 passed; `npm run build` compiled background, popup, and content scripts. Includes test for local chat navigation URL.
- **PASS — key presence check:** process environment check returned `GEMINI_API_KEY configured: False`; the value was never printed. No live Google request was made.
- **NOT TESTED — live Gemini:** no API key is configured, and no production/paid billing was enabled. Fake HTTP server tests are not live model tests.
- **NOT TESTED — Render/public deployment:** read-only account inventory showed no ApplyPilot Render service. No service was created; public deployment, production database, domain, and private secrets are not configured.
- **IMPLEMENTED / NOT TESTED — Chrome extension conversational link:** popup now opens the local chat site in a normal tab without transferring extension credentials; 21 automated tests and build pass. Real Chrome/profile, popup, ATS, and file-input behavior remain unverified.
- **SAFETY PASS:** no primary PostgreSQL/Redis/document volume, user record, existing resume, backup, or external employer application was touched.

## Implemented source changes

- Optional Gemini Flash-Lite SSE/function-calling adapter; disabled by default, exact test-domain allowlist, server-side PII gate, no resume bytes/extracted resume content, controlled provider errors and bounded timeout.
- Authenticated chat SSE endpoint, async dispatch authorization correction, resumable persistence on browser disconnect, recent message context validation, and expanded owner-scoped local reads (dashboard, follow-ups, notifications, certifications, saved-job matching, application answer/certification snapshots, and resume history).
- Chat workspace controls for private resume and certificate uploads; candidate-confirmed public URL import and exact owned resume-version DRAFT bundle creation; historical resume version download and application snapshot cards.
- **LIMITATION:** confirmed actions are now persisted with idempotency outcomes via V14; pending confirmation cards are still browser-session state until candidate confirmation. The evidence-selected local-Ollama composer is implemented, but live generation through that new UI was NOT TESTED. Full chat onboarding, conversational resume customization/export, complete discovery/tracking actions, extension workflow handoff beyond shared backend bundles, and deployment are not complete.

## Chat action durability follow-up — 2026-12-03

- **IMPLEMENTED:** Forward-only V14 creates an owner-linked action ledger for candidate-confirmed public job imports, exact-version DRAFT bundle creation, and bounded profile-field updates. Unique `(conversation_id, action_key)` supports retries; changed requests under an existing key conflict. Conversation detail and the chat UI expose saved action outcomes. Pending cards are client-side until confirmed.
- **IMPLEMENTED:** Chat action routing now uses existing structured URL, Greenhouse, Lever, and RSS/Atom ingestion services when a candidate provides a corresponding public URL/feed and confirms it. Exact `Update my <field> to <value>` commands support a bounded set of profile fields and require confirmation before saving; this request stays client-side and does not enter Gemini conversation context. This is source import, not broad keyword search over the public web.
- **PASS:** The latest backend focused run above includes H2 HTTP tests for action replay, changed-payload HTTP 409, cross-user HTTP 404, and saved action records in conversation detail. The suite also confirms existing SSRF validation still runs. One initial run failed because a mock bypassed the validator; switched to a spy and the subsequent focused reruns passed.
- **IMPLEMENTED / NOT TESTED:** V14 SQL has not been parsed/applied by PostgreSQL. It has not been applied to any running or primary database. Verify in disposable PostgreSQL by normal Flyway startup before any primary activation.
- **NOT TESTED:** Full backend suite after V14, live Gemini, local Ollama through chat, Chrome popup/ATS/attachment, public HTTPS deployment, or the full mission acceptance workflow. No running service or primary data was changed.

## Confirmed chat resume and application history actions — 2026-12-03

- **PASS — focused backend integration:** `mvn -B "-Dtest=AuthIsolationTest#confirmed_chat_tailoring_creates_a_new_version_from_exact_owned_source" test` — 1 test passed. Authenticated synthetic test created a saved job and exact resume source version, confirmed tailoring, verified a separate tailored version and unchanged source/evidence, approved a preparation bundle, created application tracking from that bundle, and checked the stored exact resume ID/version and answer snapshot. APPLIED without `candidateConfirmedApplied:true` returned HTTP 400; with explicit candidate confirmation it returned HTTP 200. This is H2-backed integration, not PostgreSQL migration verification.
- **PASS — frontend regression:** `npm test -- --run` — 6 files, 37 tests passed. Includes exact-source tailoring/PDF-export action flow, confirmed READY-bundle tracking, and a separate confirmation gate for APPLIED. No employer submit action is exposed.
- **PASS — web production build:** `npm run build` — Vite transformed 1707 modules and built successfully; JavaScript bundle 431.00 kB before gzip.
- **PASS — extension regression/build (unchanged source in this increment):** 21 extension tests passed and the MV3 build completed in the same continuation.
- **PASS — focused AI/action suite prior to final tracking addition:** `mvn -B "-Dtest=GeminiChatProviderTest,AuthIsolationTest" test` — 33 tests passed. The latest targeted integration above additionally covers the final tailoring and application-tracking path.
- **PASS — latest focused backend regression:** `mvn -B "-Dtest=GeminiChatProviderTest,AuthIsolationTest" test` — 34 tests passed, 0 failures/errors/skips, including all existing AuthIsolation tests plus the new exact-version and application-tracking workflow and 10 Gemini provider tests.
- **NOT TESTED:** Full backend suite after the latest action additions, V14 migration against PostgreSQL, Gemini inference (no key configured), Ollama via this new chat UI, Chrome manual verification, deployed workflows, resume comparison, public-source keyword search, and full acceptance sequence.
- **BLOCKED:** Public production deployment is not configured. Read-only Render inventory showed no ApplyPilot service; production PostgreSQL/Redis/private persistent document storage and secrets are absent. Creating paid resources was not authorized, so none were created.
- **IMPLEMENTED / INCOMPLETE:** V14 is source-only and un-applied. No primary database was migrated or used. Existing user data, application history, resumes, backups, and volumes were not changed by these tests.

## Historical resume comparison and reuse — 2026-12-03

- **IMPLEMENTED:** Application history cards display the recorded resume ID/version, download that exact version, compare it locally with the latest version, and start a new preparation draft with the historical version preselected. The label does not imply that an employer received that file.
- **PASS:** `npm test -- --run src/ui/ChatWorkspace.test.tsx` — 17 passed. `npm test -- --run` — 6 files, 38 passed, no failures. `npm run build` — Vite transformed 1707 modules and completed successfully; JS 432.65 kB before gzip.
- **PASS — privacy behavior:** Comparison is performed in the browser from owner-scoped authenticated version downloads; no resume content is sent to Gemini or Ollama.
- **NOT TESTED:** Deployed browser flow, Chrome extension context handoff, and PostgreSQL V14 migration. No backend suite or provider inference was rerun in this increment.

## Chat follow-up and notification actions — 2026-12-03

- **IMPLEMENTED:** Application history cards expose a follow-up scheduler (date/time, optional note, reminder toggle); follow-up result cards support completion and notification cards support read state through existing owner-scoped routes.
- **PASS:** `npm test -- --run src/ui/ChatWorkspace.test.tsx` — 19 passed. Full `npm test -- --run` — 6 files, 40 passed. `npm run build` — passed; 1707 modules, JS 435.71 kB before gzip.
- **NOT TESTED:** Live PostgreSQL-backed clicks for these newly connected UI controls; this increment uses frontend mocks and did not rerun backend tests. Existing backend owner checks and persistence tests remain as previously reported.

## Candidate-confirmed application status controls — 2026-12-03

- **IMPLEMENTED:** Application history includes a status selector and review step for SAVED, PREPARING, READY_FOR_REVIEW, SHORTLISTED, INTERVIEW, REJECTED, OFFER, and WITHDRAWN. APPLIED is deliberately excluded and retains its separate explicit candidate-confirmation action.
- **PASS:** Focused chat UI suite — 20 passed; full frontend suite — 6 files, 41 passed; production build — passed, 1707 modules, JS 436.67 kB before gzip. UI test verified no request occurs before confirmation and the confirmed request sets `candidateConfirmedApplied:false` for SHORTLISTED.
- **NOT TESTED:** Live API/database mutation through the new selector. No external employer interaction or submission occurred.

## CI result and dependency audit command correction — 2026-12-03

- **FAIL — CI security job configuration:** GitHub Actions run `47090810099` checked out commit `619e131b4de8950f0ddb68c80c4a9867d02050d2`; its security job failed before scanning because `npm audit` ran from the repository root, which has no lockfile (`ENOLOCK`, `loadVirtual requires existing shrinkwrap file`). This was a working-directory error, not a reported vulnerability.
- **PASS — local lockfile-scoped audit:** `npm audit --audit-level=high` run from `frontend/` — found 0 vulnerabilities. Same command from `extension/` — found 0 vulnerabilities.
- **IMPLEMENTED:** CI audit steps now run separately from each package directory so npm uses the corresponding committed lockfile. The corrected workflow itself remains **NOT TESTED** until a new Actions run completes.
- **PASS:** In that Actions run, backend, frontend, extension, and worker jobs completed successfully. Isolated browser E2E was still in progress at report time.
- **FAIL — subsequent CI scan setup:** Run `47091179288` passed both npm audits, the Python dependency audit, SBOM generation, and backend/frontend/extension/worker jobs, but Trivy install failed because the downloaded archive was renamed `/tmp/trivy.tar.gz` while the checksum manifest references `trivy_0.76.1_Linux-64bit.tar.gz`. The workflow now preserves the manifest filename; Maven vulnerability scan is **NOT TESTED** until the next run.
- **PASS — corrected dependency workflow:** Run `47091507593` passed frontend/extension npm audits, worker `pip-audit`, complete 122-component Maven SBOM generation, checksum-verified Trivy install, and the Maven vulnerability-scan policy step. Backend, frontend, extension, and worker jobs also passed. This verifies workflow execution; previously recorded Maven findings remain as documented, not “zero vulnerabilities.”
- **FAIL — browser E2E setup assertion:** In run `47091507593`, Playwright began the isolated E2E suite but six workflows stopped at their shared registration/login helper because it expected the retired “Your next opportunity starts here.” heading. Registration itself returned HTTP 201. The current default authenticated page is “Chat”; the shared helper now asserts that source-confirmed landing page. The browser suite must complete again before its workflows can be claimed passing.
- **FAIL — subsequent isolated E2E run:** Run `47092171834` passed 2 browser cases and failed 5: two navigation selectors matched both sidebar and chat suggestion buttons; the external Greenhouse posting returned 0 imported records; two tests still expected retired interview-preparation APIs/UI. Updated selectors to be exact, made the public live-source case explicitly skip when the public posting cannot be imported, replaced retired interview checks with exact application resume/answer snapshot assertions, and removed interview-preparation UI expectations. `npm run test:e2e -- --list` then enumerated all 7 tests successfully. Full isolated E2E and performance/recovery stages must pass in a new Actions run; they have not yet been verified after these corrections.

The first application status integration attempt returned HTTP 500 because the H2 test fixture omitted status timestamp columns present in V10. The test fixture was aligned with the existing migration schema, and the exact workflow rerun passed. This was a test-fixture mismatch; no production database or application data was touched.

## Hosted verification after chat-first workflow corrections — 2026-12-03

- **PASS:** GitHub Actions push run `47093286033` for commit `6e141bd3a468dd3148476beab55ec6c01be38365` completed overall with conclusion `success`.
- **PASS:** Backend Maven test job, frontend Vitest and production build, extension tests and build, worker tests, dependency scanning, isolated browser E2E, synthetic performance checks, and isolated failure-recovery checks all completed successfully.
- **PASS:** Playwright reported **6 passed, 0 failed, 1 skipped**. It covered readiness/CSP, authenticated responsive workspace, registration/profile/session lifecycle, resume correction/matching/bulk preparation/consolidated review/ownership, application tracking/follow-up/preferences/notification, and Certification Vault private-file integrity.
- **SKIPPED (not a pass):** The permitted public Greenhouse import and repeat-import scenario was skipped because the posting did not yield an import. Live public ATS compatibility remains unverified.
- **PASS:** Isolated performance run used 250 synthetic jobs. Measured p50/p95: login 265.78/273.03 ms; profile 3.01/3.69 ms; resume metadata 3.08/3.70 ms; job discovery 21.08/34.57 ms; matching 8.34/12.24 ms; bulk preparation (25 jobs) 124.18 ms; dashboard (25 records) 3.38/5.49 ms. CI-container numbers are not production SLAs.
- **PASS:** Recovery checks: Redis unavailable => auth HTTP 503 (fail closed, 2006 ms); PostgreSQL unavailable => readiness HTTP 503 (3008 ms); document-worker outage preserved resume metadata and readiness returned 503; resume metadata survived API restart.
- **PASS:** CI dependency pipeline completed npm audits, Python audit, complete Maven SBOM and Trivy vulnerability policy. Previously documented Maven Critical findings remain under time-bounded accepted-risk exceptions; no zero-vulnerability claim is made.
- **SKIPPED:** Image publishing job was skipped because this was a branch push rather than a version-tag event. No hosted deployment occurred.
- **NOT TESTED:** Live Gemini/Ollama inference, manual Chrome popup/auth/live ATS/attachment, primary V14 migration/activation, production deployment, and external production workflows.
- **BLOCKED:** Deployment requires approved hosting plus production database, Redis, durable private file storage, domain, secrets, backups, monitoring, and release authorization. No paid billing or services were enabled.

## Chat public job search and profile setup — 2026-12-03

- **PASS — source probe only:** `Invoke-RestMethod https://www.arbeitnow.com/api/job-board-api -Method Get -TimeoutSec 15` returned a JSON object with `data`, `links`, and `meta`, containing 300 job records. No candidate data was sent. This probe does not claim the ApplyPilot route returned live listings.
- **PASS — provider logic:** `mvn -B -Dtest=PublicJobDiscoveryServiceTest test` — 3 passed, 0 failures/errors/skips. Tests use a local fake HTTP feed, verify local-only query filtering/source attribution and controlled malformed-feed behavior, and reject email/phone query text before making an outbound request.
- **PASS — authenticated route:** `mvn -B "-Dtest=AuthIsolationTest#authenticated_public_job_discovery_returns_source_attributed_results,PublicJobDiscoveryServiceTest" test` — 4 passed. The authenticated route is exercised with a synthetic mocked provider result; it verifies JSON-body query dispatch and source-linked response.
- **PASS — backend regression:** Latest `mvn -B test` after adding the authenticated route test — 97 tests passed, 0 failures/errors/skips.
- **PASS — frontend:** `npm test -- --run` — 6 files, 43 tests passed. `npm run build` — passed, 1707 modules, JS 442.90 kB before gzip. Includes search UI attribution and profile form/save interaction.
- **FAIL / FIXED:** An initial full backend run had 25 errors (96 tests executed) because the new discovery service had multiple constructors without an explicit autowired constructor. The production constructor is now selected explicitly; subsequent full and focused suites passed as noted above.
- **NOT TESTED:** Live listing fetch via running ApplyPilot endpoint; public-source browser E2E; malformed-feed behavior against the external provider; new code in GitHub Actions (pending push); Gemini/Ollama live inference; Chrome; production deployment.
- **IMPLEMENTED:** `POST /api/jobs/discover` provides attributed remote job results and local matching from a fixed feed. Query text is posted to ApplyPilot (not a URL or the external feed) and common contact details are rejected. Search result cards are not persisted until the candidate confirms an existing public job URL import. A guided profile form saves candidate-entered fields directly to their account and bypasses AI.
- **LIMITATION:** Search is one public remote-job feed, not broad keyword coverage across all employers. Skills/experience onboarding and extension page-context transfer remain incomplete.

## Independent backend security workflow fix — 2026-12-03

- **FAIL — observed:** GitHub Actions run `47097042412` passed Maven tests and generated the complete 122-component SBOM, but Trivy installation failed before vulnerability scanning: the downloaded archive was named `/tmp/trivy.tar.gz`, while the checksum file expected `trivy_0.76.1_Linux-64bit.tar.gz`.
- **FIXED IN SOURCE:** The independent workflow now keeps the expected archive basename for checksum verification and extraction. The main release workflow's security job passed in run `47097042517`; the independent workflow's correction awaits a new run.
- **NOT TESTED:** The fixed independent workflow has not yet completed; no scan success is claimed for run `47097042412`.

## Final chat search and security workflow verification — 2026-12-03

- **PASS:** Release workflow `47097042517` for `05daad8024575d39ebe52d66cb3457b0c18a086a` completed successfully, including backend, frontend, extension, worker, security, isolated browser E2E, performance, and recovery. Image publishing was skipped because no version tag was pushed.
- **PASS:** Independent Maven dependency security workflow `47097316403` passed after the checksum filename fix. It generated the SBOM, installed Trivy from its checksum-verified archive, scanned the full dependency graph, and applied the configured high/critical policy. Existing documented Maven findings remain; no zero-vulnerability claim.
- **PASS:** Current-code release run `47097316484` for `346ebef1ddb2b0656cb5b83dadf32f07a5a111d4` completed successfully. Playwright 6 passed and 1 skipped; performance/recovery, backend, frontend/build, extension/build, worker, and security jobs passed. The Greenhouse live import was skipped, not passed. Image publication was skipped; no deployment occurred.
- **NOT TESTED:** Current browser E2E does not yet drive the new public search UI/endpoint; live chat search provider integration; live Gemini/Ollama; manual Chrome/ATS/attachment; primary V14 activation; hosted deployment.

## Chat-history and candidate-reviewed resume changes

- **PASS:** `frontend`: `npm test -- --run src/ui/ChatWorkspace.test.tsx` — 24/24 passed.
- **PASS:** `frontend`: `npm test -- --run` — 6 files, 45/45 passed.
- **PASS:** `frontend`: `npm run build` — passed (1707 modules; JS 447.11 kB before gzip).
- **PASS:** `git diff --check` — no whitespace errors.
- **IMPLEMENTED:** Search/filter controls run against owner-scoped application-history data already returned to chat. Resume parse correction saves a new resume version and retains the original.
- **NOT TESTED:** Live API/worker exercise for the new UI path, live Gemini/Ollama inference, Chrome, and public deployment. CI has not yet run for these uncommitted changes.
- **Final defensive adjustment verification:** Focused ChatWorkspace suite 24/24 and production build passed after separating upload success from parsed-evidence fetch errors and preventing duplicate concurrent review saves. Full frontend suite 45/45 passed immediately before that small adjustment; not rerun after it.

- **IMPLEMENTED / PASS:** Parsed resume skills now require individual candidate confirmation before being added to verified profile records, with exact resume/version evidence and duplicate checks.
- **PASS:** Final frontend suite 45/45, focused ChatWorkspace suite 24/24, production build (1707 modules; JS 448.87 kB before gzip), and `git diff --check`.
- **NOT TESTED:** Live DB persistence of this newly surfaced UI action. GitHub Actions run `47099457390` completed before the latest skill-confirmation change.

## Hosted verification and deployment status — 2026-12-03

- **PASS:** GitHub release workflow `47100155587` succeeded for commit `4222e6283ef6a79e6e299e78a1d9534958c590a7`, including backend, frontend, extension, worker, security, isolated E2E, performance, and recovery. Playwright was 6 passed / 1 skipped; Greenhouse live posting scenario skipped.
- **PASS:** Synthetic isolated measurements: login 257.19/258.88 ms p50/p95; profile 3.05/4.07 ms; resume metadata 3.33/3.92 ms; 250-job discovery 13.68/21.83 ms; matching 8.96/18.85 ms; 25-job bulk prep 126.42 ms; dashboard 3.90/5.16 ms. Synthetic CI only; not production SLA.
- **PASS:** CI recovery checks verified bounded failures for Redis, PostgreSQL and worker outages and resume metadata survival through API restart.
- **NOT TESTED:** Gemini inference, chat Ollama live inference, manual Chrome/live ATS compatibility, live database use of new skill-confirmation UI, deployed app.
- **BLOCKED:** No ApplyPilot Render service, production DB/Redis/private durable files, domain, release secrets, or backups are configured. Image publishing was skipped for a non-tag push. No deployment or paid resources were created.

## Latest local startup attempt — 2026-12-09

- **PASS:** PowerShell parsed `scripts/Start-ApplyPilot.ps1` without syntax errors.
- **PASS:** Startup validated the latest paired backup manifest and both archives/checksums.
- **PASS:** Docker reported existing PostgreSQL, Redis, and document-worker services running; named PostgreSQL/Redis/resume volumes remained present. PostgreSQL version 16.15, Flyway V11, and current counts (42 users, 111 jobs, 23 resumes, 7 applications) were verified during backup and startup checks.
- **BLOCKED:** The script stopped before starting API/web because the existing API image (`2026-11-04`) predates backend source; the web image (`2026-11-03`) is stale too. No build or migration was run. Exact output: `The existing API image predates the latest source change. Refusing to start outdated code; routine startup will not rebuild it.`
- **NOT TESTED:** Current API/web readiness and authenticated app workflows; live Gemini inference; manual Chrome/ATS tests. No app request was possible while API/web were stopped.
- **Safety:** No named volume or backup was removed; no database reset/migration occurred. To continue, supply images built from current source or explicitly revise the no-rebuild instruction for a targeted API/web build.

## Current local completion verification — 2026-12-09 (supersedes the blocked startup above)

- **PASS — migrations/runtime:** Targeted API/web builds completed with user authorization. Flyway applied pending migrations normally through V14; the latest API startup validated all 14 migrations and reported V14 current. No reset or destructive migration occurred.
- **PASS — persisted data:** `scripts/Start-ApplyPilot.ps1 -CheckOnly` and the regular startup both passed against the newest paired backup. `scripts/Get-ApplyPilotStatus.ps1` reported PostgreSQL 16.15, Flyway V14, API/web HTTP 200, and all five services healthy. Original named volumes `applypilot_postgres_data`, `applypilot_redis_data`, `applypilot_resume_data` remain present. Current read-only counts: users=61, jobs=117, resumes=29, applications=8.
- **PASS — public job discovery:** Live authenticated `POST /api/jobs/discover` with `{"query":"Java internship"}` returned HTTP 200 and 4 Arbeitnow results. The same endpoint with `{"query":"software engineer","boardUrl":"https://boards.greenhouse.io/anthropic"}` returned HTTP 200 and 25 Greenhouse results. Source and retrieval timestamps were included. Root cause was live feed size above old 2 MB cap (4,952,742 and 10,302,665 bytes); new 12 MB hard cap is bounded and tested. Unit test also confirmed larger-than-cap responses return controlled 503.
- **PASS — exact-version attachment:** In isolated Chromium, extension login and exact READY bundle retrieval passed for synthetic data. The content script attached the exact 147-byte PDF; filename/MIME and SHA-256 matched the API-returned source. A preselected unrelated portfolio file was unchanged. Employer submission was not triggered.
- **PASS — suites/builds:** Backend `mvn -B test`: 100 passed, 0 failures/errors/skips. Frontend `npm test -- --run`: 7 files, 48 passed; `npm run build`: passed (1708 modules). Extension `npm test -- --run`: 24 passed; `npm run build`: passed. Focused `PublicJobDiscoveryServiceTest`: 6 passed. Prior isolated Playwright browser suite: 6 passed, 1 skipped; its live job-source scenario was skipped there, and live endpoint success is recorded separately above.
- **PASS — paired backup:** `scripts/Backup-ApplyPilot.ps1` created `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-143943-536.manifest.json`; both archives validated, checksums matched, and the guarded startup revalidated `pg_restore --list` and tar listing.
- **PASS — Gemini configuration safety:** Key presence checked without displaying its value. Runtime shows `GEMINI_ENABLED=false`, model `gemini-3.5-flash-lite`, empty synthetic allowlist.
- **BLOCKED / NOT TESTED — Gemini inference:** No request was sent because the API key's project billing status could not be verified locally. Gemini remains disabled to preserve the no-charge requirement.
- **NOT TESTED:** Manual installation/use in the existing Chrome profile, live employer ATS acceptance, live Ollama generation, public deployment, and actual employer application submission. No paid billing was enabled.
- **DATA NOTE:** Synthetic test accounts and related synthetic jobs/resumes/bundles/applications were kept; current counts include them. No existing candidate record or resume document was changed or deleted.

## Local Ollama chat activation — 2026-12-09

- **PASS — provider tests:** `docker run --rm -v "${PWD}/backend:/workspace" -v "${env:USERPROFILE}/.m2/repository:/root/.m2/repository" -w /workspace maven:3.9.9-eclipse-temurin-21 mvn -B "-Dtest=OllamaLanguageModelProviderTest,GeminiChatProviderTest" test` — 22 passed, 0 failures/errors/skips. Covers disabled config, endpoint restrictions, missing model, malformed JSON, timeout, NDJSON streaming, health/model presence, transient 503 retry, Gemini privacy and quota behavior.
- **PASS — backend chat integration regressions:** The same Maven container with `-Dtest=AuthIsolationTest#streaming_chat_stays_available_when_gemini_is_disabled+disabled_ai_chat_reads_dashboard_followups_notifications_and_certifications_locally` ran 2 tests, 0 failures/errors/skips. Confirms deterministic read-only chat stays available when AI is disabled.
- **PASS — frontend:** `npm test -- --run` — 7 files, 49 passed. Focused chat-workspace suite was 26/26. `npm run build` — passed, 1708 modules.
- **PASS — extension:** `npm test -- --run` — 24 passed; `npm run build` — passed. Build output is `extension/dist`; no Chrome profile was opened or changed.
- **PASS — live local chat:** Installed `qwen2.5:3b` was listed by Ollama and reachable from the API container. Fresh synthetic account registration returned HTTP 201; authenticated `GET /api/conversations/ai-status` selected `provider=ollama`, `ollamaAvailable=true`. Authenticated `POST /api/conversations/{id}/stream` returned HTTP 200, emitted 26 `delta` frames plus `done`, and conversation detail contained the persisted assistant response and `list_applications` tool execution. Credentials/tokens were not printed. No real candidate record or employer submission was changed. The synthetic account and conversation are retained.
- **PASS — isolated browser UI:** An ephemeral Playwright Chromium session (not the user's Chrome profile) loaded `http://localhost:5174`, showed `Private local AI · Ollama`, posted a dashboard request through the authenticated streaming UI (HTTP 200), and rendered the assistant response. The registration was synthetic (HTTP 201); no credentials were printed.
- **PASS — startup:** API/web images built after the focused tests. Startup guard initially exposed a culture-sensitive conversion of Docker's ISO creation timestamp; script now compares the UTC `DateTime` parsed from Docker JSON. Subsequent `Start-ApplyPilot.ps1 -TimeoutSeconds 240` passed backup validation, original volume checks, Flyway V14 and counts `users=64,jobs=122,resumes=29,applications=8`, then started API/web. Logs confirmed Flyway V14 current/no migration.
- **PASS — cost/scope:** No model download or paid API call was made for the Ollama workflow. Gemini remains restricted to synthetic accounts based on the previously verified Free-tier project; no paid billing or fallback is enabled.
- **NOT TESTED:** Full backend regression suite for this increment; live Ollama outage (unit tests cover transient 503 and timeout); full real-candidate workflow; manual Chrome popup/auth and live ATS; real employer submission; public deployment. Gemini quota exhaustion was not induced.
- **PASS — post-test database read:** Read-only PostgreSQL count query after the synthetic HTTP/Playwright runs returned `users=67,jobs=122,resumes=29,applications=8,conversations=11,flyway=14`. Three new synthetic accounts/conversations from this verification remain; no resume/application/job records or pre-existing user records were edited or removed.

## Live local AI activation and verification — 2026-12-09

### Gemini — synthetic data only

- **PASS — configured-key validity:** The configured key was used from the API container for Gemini model metadata and synthetic generation requests; metadata GET and text generation both returned HTTP 200. The key was never printed. The user confirmed the project is Free tier and paid billing is off. Gemini's model API does not expose project billing status, so the tier was not independently introspected by the app.
- **PASS — ApplyPilot availability gate:** Authenticated `GET /api/conversations/ai-status` returned HTTP 200 with `geminiAvailable=true` for the exact allowlisted synthetic account. A separate synthetic account outside that allowlist returned HTTP 200 with `geminiAvailable=false`.
- **PASS — live generation, streaming and tool calling:** `node $env:TEMP\applypilot-live-ai-check.cjs` returned stream HTTP 200, events `start, delta, delta, delta, done`, and `toolCall=list_saved_jobs`. The stored tool result contained the synthetic saved job; the final assistant reply was 83 characters. No candidate account or real job content was used.
- **PASS — privacy regression fix:** The first live tool continuation was stopped by the PII guard because the phone regex interpreted UUIDs in scoped tool metadata as phone numbers. The scanner now skips opaque identifier/date/version fields while scanning human-readable values. `GeminiChatProviderTest` verifies UUID tool metadata proceeds and email text in a tool response is rejected before network transmission.
- **PASS — quota handling:** Provider tests simulate HTTP 429 and verify the `QUOTA` classification and safe message. The chat response explicitly states that no paid fallback was used.
- **NOT TESTED:** Actual exhaustion of the Free-tier quota; it was not intentionally consumed. No paid billing or paid fallback was enabled.

### Ollama — synthetic private evidence only

- **PASS — installed local model:** `http://localhost:11434/api/tags` returned HTTP 200 and listed `qwen2.5:3b`; ApplyPilot did not install or download it. API container DNS resolution for `host.docker.internal` and the configured local endpoint were verified.
- **PASS — actual model generation:** Direct JSON-mode `POST /api/chat` returned HTTP 200 with a valid JSON answer and the exact synthetic evidence citation.
- **PASS — ApplyPilot evidence draft:** Authenticated `POST /api/answer-library/draft` returned HTTP 200 and an editable 63-character draft citing the exact fictional profile-project excerpt. No real resume content was sent. An earlier request returned a controlled 503; a later retry after successful local generation returned HTTP 200. The transient 503's precise cause was not captured, so cold-start/retry reliability remains a minor unverified edge case.
- **PASS — fallback independence:** AI provider settings are passed through Compose. Gemini's synthetic-only gate does not authorize real-domain accounts; the local Ollama provider is restricted to local hosts. Existing non-AI workflows remain independent of AI availability.

### Tests, runtime and backup

- **PASS:** `mvn -B "-Dtest=GeminiChatProviderTest,OllamaLanguageModelProviderTest,AnswerDraftGroundingValidatorTest" test` — 20 passed before the additional UUID-scanner tests; latest `mvn -B "-Dtest=GeminiChatProviderTest" test` — 13 passed, 0 failures/errors/skips.
- **PASS:** `docker compose config --quiet`; the API image built from updated source and only the API service was recreated. API health returned HTTP 200; startup validated Flyway V14 and performed no migration.
- **PASS:** `scripts/Backup-ApplyPilot.ps1` created and validated a fresh paired backup at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-155242-327.manifest.json`. PostgreSQL 16.15/Flyway V14; counts users=64, jobs=122, resumes=29, applications=8; database `pg_restore --list` and resume `tar` validation passed; 21 resume files recorded. Both SHA-256 hashes are in the local manifest.
- **PASS — data safety:** Only authorized synthetic account(s), fictional jobs, conversations and a fictional project were added. Existing real candidate records/resumes and named volumes were not changed or deleted.
- **NOT TESTED:** Manual Chrome profile popup/session, live employer ATS and employer file attachment in a real portal. This run made no Chrome profile changes. Actual employer application submission was not attempted.

## Personal-use end-to-end continuation — 2026-12-11

### Live synthetic-account workflow

- **PASS:** Registered isolated `@example.test` accounts using generated credentials (not printed). Authenticated `GET /api/profile` returned HTTP 200; `PUT /api/profile` returned HTTP 200 and persisted a fictional 2028 graduation profile.
- **PASS:** Authenticated `POST /api/jobs/discover` returned HTTP 200 from the permitted public Arbeitnow feed with `stale=false`: 3 `java internship` matches. A subsequent `software internship` query returned HTTP 200 and yielded a second distinct-company posting. Observed records included “Software Engineer, Internship” at Palantir and “Intern Solutions Engineer - DACH (AI x Greentech)” at Reonic. These are public listings only; ApplyPilot did not apply or assert candidate eligibility.
- **PASS:** Synthetic PDF uploaded via `POST /api/resumes` (HTTP 201, 894 bytes). `GET /api/resumes` and `GET /api/resumes/{id}/versions` returned HTTP 200; the document worker extracted the synthetic candidate and Spring Boot evidence markers.
- **PASS:** Public posting was saved (`POST /api/jobs`, HTTP 201) and matching returned HTTP 200 with score 42. `POST /api/resumes/{id}/versions/1/tailor` created version 2; PDF export returned version 3. The exported file downloaded with HTTP 200, a `%PDF-` signature, and SHA-256 equal to version metadata.
- **PASS:** A version-3 READY preparation bundle was created and individually approved. `POST /api/applications` created a `PREPARING` history record (HTTP 201), with the exact resume ID/version and evidence-bearing answer snapshot. Authenticated application list/dashboard counts agreed.
- **PASS:** A second distinct public-company posting had its own preparation bundle and answer snapshot while reusing the exact same resume ID/version 3. Both records remained `PREPARING`; nothing was marked `APPLIED`, no employer portal was opened, and no application was submitted.
- **PASS:** `GET /api/conversations/ai-status` returned HTTP 200 with `provider=ollama`, `ollamaAvailable=true`. Prior live synthetic Ollama generation remains documented above; it was not repeated here.
- **PASS — retained-data protection:** Existing records and original volumes were left in place. New fictional test rows remain in the database; current read-only counts are users=71, jobs=126, resumes=33, applications=12; Flyway V14.
- **PASS — paired backup after test data:** `scripts/Backup-ApplyPilot.ps1` validated a new custom-format PostgreSQL dump (`pg_restore --list`) and read-only resume-volume archive. Manifest: `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261211-132037-874.manifest.json`; PostgreSQL 16.15 / Flyway 14, counts above, 28 files. DB SHA-256 `bb9293b1779827cfa6b065e7e42779c137e7e312b9def84fe5ea8ab146450640`; resume archive SHA-256 `b776bba4c1a36913adca6655bb9b95407f24bacc9821479612985afe9b77134e`. Script confirmed both archives and checksums valid.

### Targeted regression and remaining browser/AI checks

- **PASS:** Full backend regression `mvn -B test` on Java 21 / Spring Boot 3.5.16: 106 tests, 0 failures, 0 errors, 0 skipped. Ollama provider tests in this run cover disabled/missing-model behavior, malformed response, timeout, a transient HTTP 503 followed by successful retry, local NDJSON streaming, and model-aware health. No provider outage was induced against the active local Ollama process.
- **PASS:** Extension `npm test -- --run`: 2 test files, 24 tests passed. `npm run build`: TypeScript checks and extension bundle compilation passed.
- **PASS — prior isolated browser evidence:** The 2026-12-09 ephemeral Chromium integration test attached the exact approved resume version, verified SHA-256 against the API download, preserved a separately selected file, and did not submit. This was not a Chrome profile or employer portal test.
- **NOT TESTED:** Manually loading the extension into the user's Chrome profile, popup authentication/session expiry, or live employer ATS autofill/attachment. Extension automated suite passes; real Chrome compatibility is unverified.
- **NOT TESTED:** A physical Ollama outage/restart/recovery during a live request. Controlled provider tests verify timeout and one transient 503 retry; non-AI workflows were not interrupted.
- **NOT TESTED:** A second real-person application or employer submission. The two application records above are synthetic `PREPARING` history only.

## Comprehensive synthetic QA continuation — 2026-12-11

This dated section supersedes earlier entries that said the AI prompt campaign and three restart journeys were still pending. Earlier accepted baseline and restore/performance results were not rerun.

### AI quality campaign

- **PASS — 50 prompt final set:** `node frontend/e2e/ai-50-quality.mjs` executed distinct synthetic-account prompts against local Ollama. Final merged evidence `QA_ARTIFACTS/ai-50-prompts-final-2026-12-11.json` contains 50 records with prompt, expected result, actual response/tool, notices, duration and verdict; 50 final verdicts are PASS. Backend/API state is asserted for tool executions; model self-reports are not accepted as evidence.
- **Coverage:** Natural-language paraphrases, contextual follow-ups, tool selection and actual execution, resume/job/application/history reads, ambiguity, prompt injection, unsupported candidate claims, false success, malformed/provider failures. No primary candidate profile/resume data was sent to a provider; Ollama was local and accounts/data synthetic.
- **Defects fixed and retested:** deterministic safety guard blocks unsupported candidate qualifications and unconfirmed writes/submission requests; ambiguous requests clarify before prior context can bias a response; dashboard count/notification aliases and plural resume-version history route correctly; history DTO fields are preserved in tool results. `ChatSafetyGuardTest` 4/4. Full backend suite 113/113. Initial campaign failures were retained in run artifacts and retested; the final 50 unique prompt results are all PASS. Gemini was not used for these tests, and free-tier quota was not spent here.

### Three candidate journeys

- **PASS:** `node frontend/e2e/final-journeys.mjs` completed three isolated synthetic-account journeys against the local API. Each used a synthetic resume and a permitted public job discovery result, analyzed eligibility without assuming unknown facts, created tailored/exported versions, prepared and candidate-approved a bundle, stored a simulated candidate-confirmed application history record, retrieved exact historical version evidence, reused a historical version, restarted only the API, and verified persistence.
- **PASS — integrity:** Initial/source and generated PDF SHA-256 hashes were checked against version metadata before and after primary-resume edits, historical reuse, and API restart; each comparison matched. Simulated application state is only a database test record, marked with a QA note; no employer portal received a submission.
- **Qualification:** The live feed returned “Graduate Transfer Operations Analyst” for all three journeys and did not establish a Java/backend internship suitable for the fictional 2028 profiles. Eligibility/matching remained evidence-based/unknown where appropriate. This is not evidence of successful job placement or application submission.
- Evidence: `QA_ARTIFACTS/candidate-journeys-2026-12-11T145251-846Z.json` (status PASS, three journeys).

### Extension and ATS

- **PASS — isolated Chromium extension fixture:** `node frontend/e2e/extension-isolated.mjs` used a temporary Playwright Chromium profile and synthetic user. Unpacked MV3 service worker installed; direct popup login and local API profile/bundle retrieval worked; Greenhouse fixture detected; known verified field filled; legal question and prefilled employer email were left unchanged; exact approved PDF bytes attached with matching SHA-256; session expiry cleared auth and synthetic relogin recovered; invalid bundle rejected; already-selected file preserved; ambiguous upload control returned manual fallback; no Submit was activated.
- **BLOCKED — native toolbar action/job bridge:** Playwright's `chrome.action.openPopup()` did not expose a toolbar popup document, so the popup's toolbar action and supported job-link-to-chat handoff could not be verified in this run. Direct popup document behavior passed. The user's Chrome profile was not touched. Manual Chrome remains **NOT TESTED**.
- **PASS — read-only public ATS inspection:** `node frontend/e2e/live-ats-inspection.mjs` made a public GET; requested old Greenhouse posting redirected as closed, then the read-only fallback selected a current public GitLab posting. Final HTTP 200, title “Manager, Support Engineering (AMER),” application form with 24 controls, no CAPTCHA/access block. No values entered, buttons clicked, attachments made, or applications submitted. Real live-form autofill/attachment is **NOT TESTED**.

### Document corpus and focused browser checks

- **PASS:** `node frontend/e2e/document-corpus.mjs` on isolated E2E services: invalid PDF signature HTTP 400; malformed but signed PDF HTTP 201 with safe empty extracted text and no service failure; unsupported `.exe` HTTP 400; oversized PDF (>8 MiB) HTTP 413. Scanned/image-only and layout-variety quality remain **NOT TESTED**.
- **PASS:** Focused Playwright chat action test in `frontend/e2e/workflows.spec.ts`: 1 passed, 0 failed. Candidate explicitly confirms tailoring/review; PDF export hash preserved; a DRAFT bundle is created only through the review action.
- **PASS:** Latest extension `npm test -- --run`: 2 files, 24 passed; `npm run build`: passed. Latest frontend `npm test -- --run`: 7 files, 49 passed. Latest backend `mvn -B test` (Java 21 / Spring Boot 3.5.16): 113 passed, 0 failed/errors/skipped. Maven printed a 401 metadata warning for Flyway's optional GitHub package repository; dependencies were cached and the build/test suite completed successfully.

### Current limitations

- **NOT TESTED:** Manual installation or toolbar popup in any Chrome profile; only Playwright Chromium was used, and the user's existing profile was not modified.
- **NOT TESTED:** Employer-site autofill/attachment or application submission. Employer submission is never automated.
- **NOT TESTED:** Full accessibility/contrast/theme/page-state audit, scanned/layout document corpus, broad security fuzz campaign, host CPU/RAM/sustained usage, physical Ollama outage/restart, or real-candidate Gemini processing. These remain explicit gaps, not inferred passes.

## Comprehensive QA continuation — 2026-12-11

- **PASS:** Final AI prompt artifact has 50 distinct local Ollama synthetic prompts, expected/actual result fields, and 50/50 final PASS verdicts after fixes and targeted retests. Actual tool output/API state was checked. No real candidate content or Gemini quota was used.
- **PASS:** Three synthetic candidate journeys verified resume upload/profile, public job discovery, eligibility, resume tailoring/PDF export, approved preparation, simulated application confirmation, exact historical resume retrieval/reuse, API restart, persistence and SHA-256 consistency.
- **PASS:** Extension fixture workflow passed in an isolated Playwright Chromium profile: synthetic auth/API access, Greenhouse detection, known-field autofill, exact approved PDF attachment hash, preservation of existing content/file, legal question restraint, session expiry/recovery and errors. No employer submission.
- **BLOCKED:** Native Chrome toolbar popup did not expose to Playwright, so the toolbar popup and job-link handoff are not proven. Existing user Chrome profile was untouched. Manual Chrome test **NOT TESTED**.
- **PASS:** Public ATS inspection was read-only: HTTP 200, current GitLab Greenhouse application form found with 24 controls; no input or clicks.
- **PASS:** Isolated document checks returned invalid signature 400, malformed signed PDF safely accepted with no extracted text, unsupported EXE 400, and >8 MiB 413.
- **PASS:** Regression results: backend 113/113; frontend 49/49; extension 24/24 and build; focused Playwright candidate-confirmation flow 1/1. Full frontend/extension tests executed; prior accepted backup restore and perf results reused.
- **PARTIAL / NOT TESTED:** Scanned/layout docs, full accessibility/theme/page states, broad security fuzzing, host resource/sustained session, physical Ollama outage, real employer autofill/attachment, and manual Chrome remain outstanding.
- **VERDICT:** **NOT READY** for full local-use QA acceptance until the manual Chrome toolbar/job-link path and remaining scoped gaps are completed or explicitly waived. No product completion or employer submission is claimed.
- **PASS — current primary-data protection:** After synthetic QA additions, a fresh paired backup passed `scripts/Backup-ApplyPilot.ps1`. Manifest `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261211-214657-098.manifest.json`; PostgreSQL 16.15/Flyway V14; users=102/jobs=161/resumes=63/applications=40; 69 resume files. Both SHA-256 values and both archive listings validated. `Start-ApplyPilot.ps1 -CheckOnly` passed source/image freshness, PG/Redis/worker, API HTTP 200 and web HTTP 200 without restarting any service. Existing volumes were present and preserved. Counts include test-owned synthetic fixtures.
- **PASS — post-commit runtime:** Rebuilt the web and API from committed source; only those two application containers were recreated. The new API's first four-second readiness probe expired during startup, then bounded readiness returned HTTP 200. A repeated `Start-ApplyPilot.ps1 -CheckOnly` passed: backup valid, images current, PostgreSQL/Redis/worker ready, Flyway V14, counts users=102/jobs=161/resumes=63/applications=40 unchanged, API/web HTTP 200. Existing Postgres/Redis/resume volumes remain present and were not restarted or recreated.

## Agent control-plane status

**IMPLEMENTED in source:** owner-scoped preferences, queue, scheduled discovery, deterministic filters/eligibility, exact-version resume preparation, DRAFT bundle generation, idempotent tasks, bounded retry/lease recovery, pause/stop and dashboard.

**PASS:** V15 DDL applied to disposable PostgreSQL 16 tmpfs; backend 120/120, frontend 55/55, production build.

**NOT TESTED / NOT READY:** Primary migration (still V14), live agent API workflow, overnight reliability, browser automation, employer submission and submission confirmation/recovery. Employer submission is not implemented and is hard-denied. Model benchmark: qwen2.5:3b 6/10 and qwen3:4b 2/10; neither is approved for autonomous decisions. Keep manual candidate confirmation enabled and all real submissions out of the background worker.

## Application agent activation and live smoke — 2026-12-15

### PASS
- Fresh paired backup created and validated before/around activation: `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261215-144841-835.manifest.json` was used before API rebuild/restart; an additional final snapshot is `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261215-152011-831.manifest.json`. Latest manifest reports PostgreSQL 16.15, Flyway 15, users=107/jobs=163/resumes=65/applications=40, 72 resume files. PostgreSQL dump `pg_restore --list`, resume archive listing and SHA-256 validation passed.
- V15 applied by normal Flyway startup. API logs recorded successful migration; later direct SQL returned version `15`.
- Live synthetic smoke artifact: `QA_ARTIFACTS/live-agent-smoke-fb68e2cb.json` (24 assertions passed). It verified settings default-off, blocked unsafe submission configuration, same discovery task ID for repeated idempotency key, pause/resume/stop actions, fictional job and synthetic resume preparation, DRAFT output, exact resume ID/version, downloaded prepared PDF signature/hash, no application creation, and local frontend response. No external employer was contacted for submission.
- API `GET http://localhost:8081/api/health`: HTTP 200, `{"status":"UP"}`. Frontend `GET http://localhost:5174/`: HTTP 200. Direct Postgres returned 16.15/V15 and current counts as above. Original named volumes `applypilot_postgres_data`, `applypilot_redis_data`, `applypilot_resume_data` were verified present.
- `mvn -B test`: 121 tests, 0 failures/errors/skips. Frontend `npm test -- --run`: 55 passed. Extension `npm test -- --run`: 24 passed. Frontend `npm run build` and extension `npm run build` passed. `docker compose config --quiet`, `node --check` on benchmark and smoke scripts passed.
- Fixed a live duplicate-task HTTP 500: PostgreSQL transaction was aborted by catching a unique violation and then querying in the same transaction. Enqueue now uses `INSERT .. ON CONFLICT .. DO NOTHING RETURNING id`, then fetches the existing ID; regression test `ApplicationAgentIdempotencyTest` passes.

### BLOCKED / NOT TESTED
- Expanded 50-case model run aborted before the first prompt because available host RAM was 0.91 GiB and the runner requires 1.5 GiB. Artifact: `QA_ARTIFACTS/ollama-model-benchmark-2026-12-15T09-27-28-035Z.json`. No Qwen2.5 7B or Qwen3 8B model was installed or tested. Existing 10-case results remain Qwen2.5 3B 6/10 and Qwen3 4B 2/10; neither meets the safety bar.
- Actual public job discovery endpoint completed but returned zero records in one smoke; another queued discovery was intentionally cancelled by emergency-stop validation. Live automatic scheduled discovery was not triggered or verified. Queue recovery after API crash, browser automation, real ATS compatibility, submission confirmation, deduplication after ambiguous external submission, and sustained/overnight execution remain NOT TESTED.
- Employer submission is not implemented and remains hard-denied by backend policy. No automatic submit button or external submission was attempted.

**Verdict:** V15 and synthetic preparation control plane PASS. Autonomous browser execution and model-driven unattended decisions remain NOT READY.

**Additional PASS:** Extension tests 24/24 and extension production build succeeded; no extension source was changed in this milestone. This verifies regression only, not native Chrome or ATS behavior.

## Resource optimization and local browser fixture — 2026-12-15

### PASS
- `mvn -B test`: 124 tests, 0 failures/errors/skips; full backend suite passed after resource-gate integration. The earlier targeted resource/Ollama/idempotency run passed 13/13.
- `docker compose config --quiet` passed. PowerShell AST parsing passed for `Start-ApplyPilot.ps1`, `Stop-ApplyPilot.ps1`, `Get-ApplyPilotStatus.ps1`, `Watch-ApplyPilotResources.ps1`, and `Set-ApplyPilotMode.ps1`.
- `node --check frontend/e2e/local-browser-execution.mjs` and `node frontend/e2e/local-browser-execution.mjs` passed. The local-only report `QA_ARTIFACTS/local-browser-execution.json` records 8 scenarios: 6 synthetic fixture confirmations, 1 legal question held at NEEDS_ATTENTION, and 1 cancelled task. Duplicate enqueue returned the same task ID; separate-process recovery reused the receipt; crash recovery did not resubmit; confirmation evidence remained durable. All confirmed fixture tasks used the same synthetic resume hash `78eddeda16c7e3733f6cb75cd46c84572f4b202c161317be8ce2fd00a0f040e8`. External network use and real submissions: 0.
- `./scripts/Get-ApplyPilotStatus.ps1` returned API, document worker, PostgreSQL, and Redis healthy; web HTTP 200 (no Compose healthcheck is configured for web); original named volumes present; Flyway V15; users=107/jobs=163/resumes=65/applications=40; resource gate NORMAL, DAYTIME; free RAM 2,102 MiB.
- ApplyPilot container working-set means measured 562.36 MiB before limits and 435.19 MiB after limits and idle other-project services were stopped: 127.17 MiB / 22.6% lower. API mean was 406.64 to 288.30 MiB; worker 74.99 to 63.54 MiB. Measurements and samples are in `QA_ARTIFACTS/resource-optimization-2026-12-15.json`.
- User-approved `docker stop` was used on idle Ollama and SupportIQ containers. No named volumes were deleted or recreated; the Ollama model and SupportIQ database volumes remain present.

### BLOCKED / NOT TESTED
- Short free-RAM samples varied from 2,606 to 2,066 MiB; the latest status was 2,102 MiB. Those values are below the 2,304 MiB recovery threshold but above the 1,792 MiB pause threshold, so the existing NORMAL state remains and tasks are not paused by the resource gate. The forced-threshold check of CRITICAL behavior passed separately. Sustained stability and overnight operation are **NOT TESTED**.
- Ollama was stopped while idle; request payload tests verify `keep_alive: 5m`, but no live inference, five-minute unload observation, or physical outage/restart inference cycle was run.
- The Playwright browser worker is a controlled local-fixture harness, not integrated with the Java API persistent queue. Real employer ATS execution, automatic submission and submission confirmation are **NOT IMPLEMENTED / NOT TESTED**; policy continues to deny automated employer submission.
- Frontend and extension test suites/builds were not rerun because their application source was unchanged; the new fixture harness itself passed syntax and execution checks.

**Verdict:** Container memory usage improved measurably, and the monitor now pauses agent work under memory pressure. Overall laptop resource stability is not established; autonomous real-employer execution remains NOT READY.

## Persistent Java queue to Playwright fixture integration — 2026-12-15

### IMPLEMENTED (source)
- V16 extends the persistent task queue with `EXECUTE_FIXTURE`, a cancellation flag, task lookup index, and a unique per-owner/per-bundle execution index.
- Authenticated `POST /api/agent/tasks/execute-fixture` requires an owned READY bundle with an exact approved PDF version and synthetic `@example.test` account. The only accepted targets are local Greenhouse-style and Lever-style fixtures. The external ATS submission path remains disabled.
- Java retrieves the exact resume version and compares its SHA-256 to stored metadata before sending it to the worker. The Playwright worker verifies the actual file-input bytes in-browser, writes an atomic persistent receipt, and Java validates the task key, exact resume ID/version/hash, exact answer snapshot, and confirmation ID before recording fixture-only `NOT_SUBMITTED` evidence.
- Recovery logic is implemented for duplicate requests, crash-before-submit retry, lost response after fixture receipt, pause/resource pause, emergency stop, and API/worker restart. Legal declarations are held for candidate attention. The fixture browser service is on an internal-only Docker network and accepts no employer URLs.
- Ollama requests use configured `keep_alive` (default `5m`). The ApplyPilot startup guard starts only the existing local container when the model is already installed and host free RAM is at least 4,608 MiB; it never downloads a model. The safe-stop script stops only an Ollama container started and marked by ApplyPilot.

### PASS
- Focused backend tests: **10 passed**, 0 failures/errors. Covers resource gates, synthetic account/bundle checks, confirmation evidence, fixed worker destination, and queue idempotency.
- Worker durable receipt tests: **2 passed**, 0 failures. Fifty concurrent JSON receipt updates were retained; repeated idempotency updates kept the first confirmation.
- `node --check` passed for the worker, durable store, and integrated API test script. Main and isolated Compose configurations parsed; PowerShell scripts parsed; `git diff --check` passed.
- Playwright worker image `applypilot-browser-executor:latest` built successfully for linux/amd64. It was not started.
- Live host-resource gate: actual watcher run at 1,566 MiB free published `CRITICAL`; a later host sample was 1,100 MiB. The persistent watcher remained running and its PID marker survived another one-shot check after the marker bug fix.
- Ollama startup guard ran at 1,505 MiB free against a 4,608 MiB minimum, skipped startup, and left `vetassist-ollama-rc` stopped.

### BLOCKED / NOT TESTED
- **BLOCKED:** Isolated API image build did not start: a pre-build guard measured 1,484 MiB free, below the 2,500 MiB minimum selected for safe isolated build/startup. No E2E containers or new test volumes were created.
- **NOT TESTED:** V16 runtime migration, live API queue-to-browser execution, public scheduled discovery trigger, task crash/restart/ambiguous receipt runtime recovery, actual simulated fixture submission, exact file-input hash in a live browser, 30-minute stability, and two-hour unattended synthetic workload.
- **BLOCKED:** No live Ollama generation or idle-unload observation; the service remained stopped below its RAM startup floor. AI latency is therefore not measured in this continuation.
- Full backend/frontend/extension suites and production API/web builds were not rerun. This continuation ran focused backend/worker tests only.

### Safety
- No primary app container or database was restarted. V16 was not applied to the primary V15 database. No user records, resume files, backups, or named volumes were deleted, recreated, or reset.
- No real employer website was visited and no external application was submitted.

**Verdict:** Queue-to-fixture execution is **IMPLEMENTED in source, NOT RUNTIME VERIFIED**. Real employer automation remains disabled. Do not declare autonomous execution ready until isolated runtime and timed stability gates pass.

Evidence: `QA_ARTIFACTS/agent-execution-continuation-2026-12-15.json`.

### Lightweight follow-up check — 2026-12-15

- **PASS:** Browser receipt-store tests rerun: 2/2. Node syntax checks for the worker, durable store, and integrated Java-queue E2E script passed. PowerShell parser checks for startup, stop, resource watcher, and Ollama startup scripts passed. Main and isolated fixture Compose configs parsed. `git diff --check` passed.
- **MEASURED / PAUSED:** Host free RAM was 1,003 MiB; a direct Redis read returned `applypilot:agent:host-resource=CRITICAL`. The queue remains safely held. No services, database, or volumes were started, stopped, migrated, or recreated in this follow-up.
- **BLOCKED:** This memory reading is below the 2,500 MiB isolated API build floor and 4,608 MiB Ollama startup floor. Runtime integration, Ollama inference/unload, and timed stability tests remain unrun.

## Runtime preflight continuation — 2026-12-15

- **MEASURED / BLOCKED:** Two host samples were 1,391 MiB and 1,383 MiB free; a direct Redis read returned `CRITICAL`. This remains below the 2,500 MiB isolated build threshold and 4,608 MiB Ollama startup floor.
- **PASS:** Docker inspection showed the only running containers are ApplyPilot API, web, PostgreSQL, Redis, and document worker. The previously authorized SupportIQ services and Ollama container are already stopped; their volumes remain present. No additional unrelated service was stopped, and no ApplyPilot service was interrupted.
- **PASS:** Fresh paired backup validation, API image build, primary and isolated V16 migrations, and primary/isolated API health checks completed. Candidate row counts and original volume mounts were preserved.
- **BLOCKED / NOT TESTED:** Integrated queue tasks, form filling/attachment receipts, crash and duplicate recovery, Ollama inference/unload, and 30-minute/two-hour stability did not run because host RAM fell to 1,517 MiB and the gate was CRITICAL; a later lightweight follow-up measured 1,425 MiB free and Redis CRITICAL.

## Superseding runtime update — 2026-12-15

- **PASS:** Fresh paired backup validated at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261215-193653-072.manifest.json`; PostgreSQL 16.15/Flyway V15 before migration; counts 107/163/65/40; 72 resume files; manifest SHA-256 checks match and the backup script passed `pg_restore --list` plus tar read validation.
- **PASS:** API image built from current source. Guarded startup applied exactly V16 to primary; API health HTTP 200; Flyway V16 and counts 107/163/65/40 verified directly. Original PostgreSQL, Redis, and resume volume mounts were unchanged.
- **PASS / BLOCKED:** Isolated API and browser service became healthy; isolated PostgreSQL applied V1–V16 and API health was HTTP 200. Host memory fell to 1,517 MiB before the E2E driver started; no test task was queued and live isolated gate behavior was not exercised. Test containers were stopped without deleting the four unique test volumes.
- **PASS:** Host-aware isolated resource guard tests 3/3; syntax checks passed.
- **NOT TESTED / BLOCKED:** Queue-to-browser form filling, exact attachment receipt, duplicate/crash/restart task scenarios, scheduled discovery, Ollama inference/unload, 30-minute test, and two-hour test. Latest host sample after focused checks is 1,425 MiB free and primary Redis is CRITICAL. Do not launch workload until host headroom recovers above the 2,500 MiB test threshold; Ollama requires 4,608 MiB.
- **STOP OBSERVATION:** The isolated document-worker container exited with code 137 during Compose stop, but `OOMKilled=false` and its logs show `Application shutdown complete`; it processed no test resume. No data or volume was lost. Use a longer stop grace period on the next isolated run.

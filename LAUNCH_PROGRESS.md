# ApplyPilot launch progress

## Isolated real-user cloud workspace — 17 December 2026

The separate Render Free service at https://applypilot-real-free.onrender.com uses a new
Neon database and independent encryption and signing keys. The synthetic pilot was retained.
Flyway V20 applied successfully. Registration requires a single-use email-bound invitation
delivered privately by an operator. No external AI provider or automatic employer submission
is enabled.

Live checks passed for two temporary accounts, encrypted PDF upload and download, cross-user
document and bundle denial, scheduled preparation of an exact-version PDF, application
snapshots, dashboard, follow-up, public job discovery, and isolated Chromium extension
login, controlled-form autofill and exact attachment. A real Greenhouse posting was imported
twice and duplicate prevention passed. The scheduled cloud function delivered a tick and
its daily 23:00 India schedule was restored. Test accounts were removed through account deletion.

A bounded login test exposed ingress-peer fragmentation in the original rate limiter.
Shared and email-scoped limits were added for the real workspace; final live verification
passed with eight HTTP 401 responses followed by HTTP 429. A final live test
verified supported screening answers were retained and unsupported claims excluded.
Details are in deploy/realcloud/README.md. Real employer submission and live employer form
compatibility remain unverified. No automated email service is configured.

## Batch preparation — 17 December 2026

Integrated the batch preparation UI from `92586bf`. The agent now stores an owner-validated master version, queues eligible matching saved jobs within the daily preparation limit, and verifies each exported PDF. Tailoring preserves source content and prioritizes explicit skill lists and project blocks. General saved answers are copied with evidence for review. No automatic employer submission is enabled.

Backend regression passed 137 tests, frontend passed 55 tests, and the frontend build passed. The final targeted backend build passed 14 tests. An isolated Neon branch and local API/worker passed the batch smoke test with two separate PDF versions and matching SHA-256 checksums. Browser execution and real employer submission were outside this test. The cloud pilot remains restricted to synthetic data.

Render Free deployed commit `2bae861` and applied V19. The same synthetic batch test passed against the public pilot, including the daily limit and exact PDF checksums.

In Autopilot, select an original resume version and choose “Use as automatic master”. Set the mode, enable scheduled discovery, set the daily preparation limit, save preferences and start the agent. Review generated drafts before using the extension.

## Render deployment — 17 December 2026

Render deployed commit `0808eac` to the Free plan in Singapore at https://applypilot-cardless-pilot.onrender.com. The service uses the existing isolated Neon synthetic database and original document encryption key. No personal data was migrated.

The public smoke test passed login, profile retrieval, resume parsing and tailoring evidence, original and tailored PDF hash verification, matching, saved application history and dashboard retrieval. Discovery returned HTTP 200 with 14 Java listings. The unsigned scheduler tick returned 403 and the signed tick returned 200. Flyway reported schema version 18 with no pending migrations. The service is configured for free capacity and can sleep when idle. Real employer submission remains disabled.

The existing synthetic account was reused during the smoke test. Public browser automation and private AI inference remain unavailable in this pilot. The nightly trigger is configured to wake the service and process bounded preparation work.

## Cardless cloud pilot — 17 December 2026

Neon Free hosts an isolated synthetic database and the nightly public job refresh. A scheduled invocation stored 300 listings (2,292,529 bytes). The trigger is set to 17:30 UTC daily. No personal data was migrated.

The application passed synthetic registration, login, resume parsing, tailoring, PDF download hash checks, matching, saved application history and dashboard checks against Neon. After an API restart the same hashes and history passed again. The React production build and 25 targeted backend tests passed. The Docker web service remains unverified until a cardless Render workspace is selected and deployed.

The cardless profile disables remote imports and external AI, uses database-backed rate limits and encrypted document bytes, and preserves the local profile. Continuous browser automation and private model inference while the laptop is off remain unsupported by this pilot. See [setup](deploy/cardless/README.md) and [provider limits](deploy/cardless/PROVIDERS.md).

## Comprehensive startup QA continuation — 2026-12-11

- **FIXED:** Mobile collapsed nav leaked “Explore” label from the nested `.navcount`; CSS now hides the label on narrow screens. Added Playwright regression assertion.
- **PASS:** Targeted authenticated mobile Applications browser test passed after the fix. Full frontend suite passed 49/49. Rebuilt only the main web image and recreated only the web container; `http://localhost:5174/` returned HTTP 200. An initial probe at port 3000 was the wrong port and refused connection; Compose publishes 5174.
- **PASS:** Backend 106/106, frontend 49/49, extension 24/24 and build, worker 4/4, isolated Playwright 6 passed / 1 skipped, isolated recovery 7/7. Unique automated cases 197: 196 passed, one skipped, zero failed; targeted UI regression was rerun once and passed.
- **PASS:** Existing paired backup restored to isolated QA volumes; PostgreSQL 16.15 / Flyway V14 and counts users=71/jobs=126/resumes=33/applications=12. All 28 document paths, sizes and SHA-256 hashes matched. Original resume volume remained unchanged. Successful and failed/partial QA restore volumes are retained and contain private copied data; no cleanup was performed.
- **PASS — bounded perf:** 250 synthetic jobs; login p50/p95 374.23/529.39 ms, profile 15.44/21.40 ms, resume metadata 15.73/24.04 ms, job list p95 135.97 ms, match p95 40.28 ms, dashboard p95 17.88 ms, 25-job bulk 820.98 ms. CPU/RAM, sustained load, app startup, AI TTFT, parsing and PDF timing NOT TESTED.
- **Prior live synthetic workflow reused:** Public job discovery, PDF parse, matching, tailoring/export, exact version/answer snapshots, two company-specific PREPARING records, historical PDF hash integrity and local Ollama status are recorded in `PHASE_TEST_REPORT.md`. No employer submission occurred.
- **NOT TESTED / release gates remain:** 50 distinct chat prompts with state assertions; three full simulated application journeys with history/reuse hashes after restart; manual Chrome popup/ATS; broad document edge corpus/visual PDF coverage; complete accessibility/theme pass; host resources/sustained use; broad security fuzz. Live Greenhouse browser E2E was skipped due source unavailability. See `QA_FINAL_REPORT.md`.
- **VERDICT:** Tested local personal-use workflows are operational within the recorded scope. Full QA release acceptance is **NOT READY** because required acceptance evidence remains untested. Continue with the 50-prompt local Ollama campaign and historical-hash restart journeys; then isolated Chrome verification.

## Baseline at commit `ab4d9f0` (historical)

**Repository:** `C:\Users\hp\Downloads\ApplyPilot`
**Date:** 2026-12-03
**Completed milestone commit:** `ab4d9f0` (`feat: add persistent chat-first workspace foundation`), pushed to `origin/main`.

### Implemented in source

- Authenticated chat landing page with conversation history/search, new/rename/delete, send/copy, progress/error states and responsive styles.
- Forward-only V13 persistent conversation/message/tool-execution schema.
- Account-scoped deterministic read tools for profile, resumes, saved jobs, and applications.
- Retired active interview-preparation controls and question/answer generation endpoints (410); preserved historical rows and the application `INTERVIEW` status.
- Updated API/database/architecture/readme/setup/status/test documentation.

### Verification this continuation

- Backend: `mvn -B test` — 79 passed, 0 failures/errors/skips.
- Frontend: `npm test -- --run` — 6 files, 23 passed; `npm run build` passed.
- Extension: `npm test -- --run` — 20 passed; `npm run build` passed.
- Isolated PostgreSQL 16.15 Compose validation using new `applypilot-chat-validation-*` volumes: all services healthy; Flyway V13; `/api/health` HTTP 200.
- Synthetic API: register 201; create conversation 201; send message 200; `list_resumes`/`get_candidate_profile` tool execution persisted; owner GET 200; different account GET 404.
- API-only restart: authenticated conversation retrieval after restart passed; Flyway V13 and synthetic message/tool counts remained.
- `git diff --check` passed after whitespace cleanup. Primary ApplyPilot database/volumes were not mounted, changed, migrated, or reset.

### Baseline scope and blockers (superseded below)

- Chat has no AI inference, streaming, uploads, onboarding, or write/mutation tools yet. Existing screens remain the fallback for discovery, resume editing, preparation and tracking.
- Gemini is not integrated/configured. Do not send candidate personal information to the free/unpaid tier under current Google terms; privacy and provider safeguards must be settled before candidate-data model calls. No paid service or key used.
- Public deployment, primary V13 activation, and Chrome popup/ATS/attachment checks remain NOT TESTED.
- Existing dependency exceptions and production readiness blockers remain; ApplyPilot is not production-ready.

### Exact next task

Define an acceptable data-handling/provider arrangement for candidate information, then implement the guarded model/provider and read-only structured tool orchestration with explicit confirmation gates for write actions. Continue isolated end-to-end validation before primary migration or deployment.

## Current continuation — guarded Gemini streaming and chat workflow

**Status:** IN PROGRESS from `ab4d9f0`; working tree not yet committed.

### Implemented in source in this continuation

- Optional Google Gemini streaming adapter defaults to `gemini-3.5-flash-lite`; uses the API key only in an HTTP header and requires all of: `GEMINI_ENABLED=true`, a key, a configured model, and an exact allowlisted email in a synthetic-only domain (`.test`, `.example`, or `.invalid`). Real email domains are denied even if accidentally placed in the allowlist.
- Provider parses SSE text and structured function calls, applies bounded timeouts, and maps quota, missing-model, malformed-response, and connection failures to controlled messages. There is no paid fallback or automatic model download.
- Provider sends only bounded conversation text and minimized function summaries; it never sends resume bytes or extracted resume contents. Email, phone, direct identity phrases, and sensitive identity labels are rejected before a network request. Existing conversation context is checked again before reuse.
- Authenticated API SSE stream persists user/assistant messages and owner-scoped read-tool results. Async request continuation is limited to dispatches initiated after the original authenticated request. A client disconnect no longer interrupts database persistence.
- Deterministic account tools now include profile, resume metadata/version history, saved jobs, explainable match/eligibility, application history/snapshots/dashboard, certifications, follow-ups, and notifications.
- Chat UI can upload a resume to the existing private Resume Vault, create a certification and upload its private PDF using existing routes, display progress/errors, download exact historical resume versions, and inspect the application's stored resume/answer/certification snapshots.
- Public job URL import is presented as a confirmation card and only calls the existing safe importer after the candidate clicks Confirm. Exact-version DRAFT bundle creation is also behind a confirmation card using existing ownership/version validation. V14 adds durable, owner-scoped idempotency records for imports, bundles, profile edits, resume tailoring, and application-tracking actions. Neither action submits an employer application.
- Chat can create an evidence-preserving tailored resume version from an exact owned source version and saved job, followed by a separate PDF export/download step. It can create application-history records from READY bundles, preserving exact resume/version and answer/certification snapshots. Recording APPLIED requires a separate explicit confirmation that the candidate already submitted externally; ApplyPilot does not click Submit.
- Application-history cards can download the recorded exact resume version, compare it locally against the latest version, and reuse that exact historical version in a new draft. The card labels the file as recorded rather than asserting that it was submitted to the employer.
- `GEMINI_API_KEY` is absent from the current process environment (checked as presence only). Live Gemini inference is BLOCKED pending user configuration; no secret or candidate data was sent. Free-tier terms state prompts/responses may be used to improve Google products, so real-user inference stays denied.

### Verification this continuation

- Backend focused suite before latest tailoring/application action additions: `mvn -B "-Dtest=GeminiChatProviderTest,AuthIsolationTest" test` — 33 passed, 0 failures/errors/skips, including H2 authenticated SSE/local tools and action ownership/idempotency. The latest focused integration test for exact-version tailoring and application snapshot/status actions is running. One earlier attempt failed because a test mock disabled the existing SSRF validator; changed to a spy and subsequent runs passed.
- Fake HTTP provider tests cover streaming text/function calls, non-allowlisted and real-domain denial, PII rejection, disabled-by-default, quota response, malformed SSE, and timeout; no live Google inference is represented by these tests.
- **PASS:** Frontend full suite `npm test -- --run` — 6 files, 41 passed; `npm run build` — passed (1707 modules, 436.67 kB JS before gzip). Focused chat suite — 20 passed, covering history comparison/reuse, follow-up scheduling/completion, notification read actions, and confirmed status changes.
- Extension suite — 21 passed; extension build passed. Popup now opens the local chat app without forwarding extension credentials. This is a navigation bridge only; manual Chrome verification remains NOT TESTED.
- The async SSE test previously found a real authorization continuation failure and now passes with explicit `text/event-stream` response type and restricted async dispatcher access. Latest `git diff --check` remains pending after the current edits.
- No primary PostgreSQL, Redis, resume volume, or user records were used or changed.

### Not complete / blockers

- Live Gemini generation is BLOCKED until a key is supplied/configured; actual paid billing remains disabled and is not authorized. Provider free-tier training/review terms make real-candidate data ineligible for this integration.
- Contextual Gemini generation, structured reads, file uploads, public URL/ATS/feed import, explainable saved-job match/eligibility, exact-version DRAFT bundle creation, confirmed profile edits, resume tailoring/export, application snapshot/history cards, exact historical resume comparison/reuse, and the editable evidence-selected local-Ollama answer composer are implemented in source. Chat-based application-history creation and candidate-confirmed APPLIED status are implemented. Chat Ollama live generation is NOT TESTED. Broad keyword discovery across public job sources, parser-driven onboarding review, broader status/follow-up mutations from chat, and deeper extension context handoff remain incomplete or available only in existing workspace screens.
- Chrome popup/auth/live ATS/real attachment remain NOT TESTED. Ollama live inference remains status from the prior report and was NOT TESTED this continuation.
- Production deployment/publication is NOT TESTED. The connected Render account currently has no ApplyPilot service. Production database, Redis, private persistent file storage, secrets, and a hosting configuration are not set up. No paid infrastructure was created.
- Product is not complete or production-ready. Continue the remaining chat integration, action persistence/idempotency, application history and extension flow, then targeted isolated verification before deployment.

### Immediate next task

Continue with missing chat workflows and isolated PostgreSQL migration validation. Keep Gemini live inference gated on a synthetic test key. Deployment remains blocked by the lack of production persistence, secrets, and a deployment service; no paid resources are authorized.

### Latest verified outcomes — 2026-12-03

The test results above are superseded by this latest run:

- **PASS:** `mvn -B "-Dtest=AuthIsolationTest#confirmed_chat_tailoring_creates_a_new_version_from_exact_owned_source" test` — 1 passed. Covers exact source version/evidence preservation, READY bundle tracking with matching resume/version and answer snapshot, APPLIED rejected without explicit confirmation, and candidate-confirmed APPLIED accepted.
- **PASS:** Latest combined focused backend run `mvn -B "-Dtest=GeminiChatProviderTest,AuthIsolationTest" test` — 34 passed, no failures/errors/skips.
- **PASS:** `npm test -- --run` — 6 files, 37 passed. `npm run build` — passed, 1707 modules, 431.00 kB JS before gzip. Focused chat suite — 16 passed.
- **PASS (same continuation, extension sources unchanged):** 21 extension tests passed and extension build completed.
- **IMPLEMENTED / NOT TESTED:** PostgreSQL V14 migration remains unapplied; only H2 integration was exercised. Real Gemini and chat UI Ollama inference remain NOT TESTED. Chrome manual checks remain NOT TESTED.
- **BLOCKED:** Public deployment; connected Render inventory has no ApplyPilot service and production database/Redis/document storage/secrets are not configured. No paid hosting was provisioned.
- **INCOMPLETE:** General public keyword job discovery, full parser-led onboarding, application-history search/filtering, broader follow-up management from chat, full extension context handoff, and deployed end-to-end acceptance.

### Historical resume comparison and reuse — 2026-12-03

- **IMPLEMENTED:** Application-history cards compare the exact recorded resume version with the latest version locally and start a new draft with that exact historical version selected. Card wording does not claim that the recorded file was submitted externally.
- **PASS:** Focused `npm test -- --run src/ui/ChatWorkspace.test.tsx` — 17 passed. Full `npm test -- --run` — 6 files, 38 passed. `npm run build` — passed, 1707 modules, 432.65 kB JS before gzip.
- **PRIVACY:** The browser compares versions returned by authenticated owner-scoped endpoints; resume text is not sent to Gemini or another AI provider.
- **NOT TESTED:** Deployed flow, Chrome extension handoff, PostgreSQL V14 migration, and live Gemini/Ollama inference through this chat UI.

### Chat follow-up and notification actions — 2026-12-03

- **IMPLEMENTED:** Application-history cards now open a follow-up form with due date/time, optional note, and reminder toggle. Follow-up cards can be marked complete; notification cards can be marked read. These use existing authenticated owner-scoped API routes and do not add duplicate storage models.
- **PASS:** Focused chat tests 19/19; full frontend suite 40/40; production build passed (1707 modules, 435.71 kB JS before gzip).
- **NOT TESTED:** Live database persistence for these new UI controls in a deployed session. API ownership and persistence are covered by the existing backend implementation/tests, but no backend suite was rerun in this increment.

### Candidate-confirmed application status controls — 2026-12-03

- **IMPLEMENTED:** History cards allow a limited supported status change after review confirmation. APPLIED is excluded from the ordinary selector and retains the explicit “I already submitted” gate. No employer site is contacted.
- **PASS:** Focused chat UI suite — 20 tests. Full frontend suite — 6 files, 41 tests. Production build — 1707 modules, JS 436.67 kB before gzip.
- **NOT TESTED:** Live API/database execution from the new status card; automated UI test verified the authenticated action request and confirmation gate, while existing backend tests cover the service.

### CI and browser workflow corrections — 2026-12-03

- **PASS:** GitHub run `47092171834` completed backend, frontend, extension, worker and dependency-security jobs successfully. Maven SBOM/Trivy policy step completed. CI is a code check, not a production deployment.
- **FAIL / FIXED IN SOURCE:** Isolated Playwright run in that workflow reported 2 passed and 5 failed. Causes were stale landing/page selectors, a live Greenhouse posting yielding no import, and E2E expectations for retired interview-preparation routes/UI. The E2E helper and scenarios now align with the chat-first product, preserve truthful skip behavior for a live source that is unavailable, and verify immutable application snapshots instead of interview preparation.
- **PASS:** `npm run test:e2e -- --list` — 7 tests enumerated successfully after the updates.
- **NOT TESTED:** Full isolated browser, performance and recovery suites after these corrections; awaiting the subsequent GitHub Actions run.

### Latest hosted verification — 2026-12-03

- **PASS — pushed revision:** `6e141bd3a468dd3148476beab55ec6c01be38365` (`test: assert persisted application snapshot fields`) is on `origin/main`.
- **PASS — GitHub Actions:** run `47093286033` completed with overall conclusion `success`. Backend tests, frontend tests/build, extension tests/build, worker tests, dependency security scan, isolated browser E2E, performance checks, and recovery checks all passed. Image publishing was skipped because this was a normal push, not a version tag; the run did not deploy the app.
- **PASS — browser E2E:** 6 passed, 0 failed, 1 skipped. Registration/login/session expiry/refresh/logout, profile editing, responsive layout at mobile/tablet/desktop, resume upload/correction, matching, bulk drafts/review/ownership, application tracking/follow-ups/preferences/notifications, and certificate metadata/private PDF integrity passed. Public Greenhouse import was skipped because its live posting was unavailable or returned no import; no live-source success is claimed.
- **PASS — performance (isolated synthetic Compose):** 250 synthetic jobs. Login p50/p95 265.78/273.03 ms; profile retrieval 3.01/3.69 ms; resume metadata 3.08/3.70 ms; job discovery 21.08/34.57 ms; matching 8.34/12.24 ms; bulk preparation of 25 jobs 124.18 ms; dashboard at 25 records 3.38/5.49 ms. These CI measurements are not production SLAs.
- **PASS — recovery (isolated synthetic Compose):** Redis outage caused authentication to fail closed with HTTP 503 in 2006 ms; PostgreSQL outage produced readiness HTTP 503 in 3008 ms; worker outage preserved resume metadata and readiness reported HTTP 503; resume metadata remained after API restart.
- **PASS — dependency checks:** npm audits, Python pip-audit, complete Maven SBOM generation, checksum-verified Trivy install, and Maven vulnerability policy all completed. Previously documented Maven Critical findings remain accepted-risk exceptions; this is not a zero-vulnerability claim.
- **NOT TESTED:** Live Gemini inference, live Ollama generation in the chat UI, manual Chrome popup/auth/ATS/attachment, primary V14 activation, and public deployment. The workflow's image-publish job was **SKIPPED**, not passed.
- **BLOCKED — deployment:** Production hosting and persistent PostgreSQL/Redis/private document storage, domain, secrets, backups, monitoring, and release authorization are not configured. No paid resources were created.
- **INCOMPLETE:** General keyword-based discovery from chat and parser-led onboarding are not implemented. Safe chat discovery currently supports candidate-supplied public URLs/ATS/feed imports followed by matching and chat-based preparation/history actions. The extension opens chat but does not transfer ATS page context or credentials. The product is not complete or production-ready.

### Exact next task

Agree on a zero-cost or explicitly approved production hosting and persistence plan; configure synthetic-only Gemini credentials through a secret store if live inference is required; then complete chat keyword discovery/onboarding and the extension context bridge before release. Real-user Gemini processing remains disabled.

### Chat public search and profile setup — 2026-12-03

- **IMPLEMENTED:** Added authenticated `POST /api/jobs/discover` using a fixed public Arbeitnow feed. ApplyPilot fetches a bounded feed snapshot, filters query words locally, rejects email/phone patterns, uses a short cache, caps response bytes and job descriptions, rejects redirects/malformed responses, and returns direct links/source attribution/retrieval time/stale state. Search phrases are sent in an authenticated JSON body to ApplyPilot and are not sent to the feed provider or included in the request URL. Results are read-only until the candidate confirms the existing URL-import action.
- **IMPLEMENTED:** The chat workspace now has a public listing search card, source-linked results, deterministic match/eligibility analysis, and review-before-import controls. Added a private guided profile form backed by the existing profile API; values are not sent to Gemini/Ollama and saving requires the candidate's explicit button action.
- **PASS:** Live public feed probe `Invoke-RestMethod https://www.arbeitnow.com/api/job-board-api -Method Get -TimeoutSec 15` returned HTTP success with 300 records and the expected `data/links/meta` structure. This is source availability evidence only; the integrated endpoint was tested with synthetic fixture data rather than asserting live search results.
- **PASS:** Backend provider tests `mvn -B -Dtest=PublicJobDiscoveryServiceTest test` — 3 passed (local HTTP fixture; local query filtering, attribution, contact-data rejection, malformed-feed handling). Authenticated endpoint test `mvn -B "-Dtest=AuthIsolationTest#authenticated_public_job_discovery_returns_source_attributed_results,PublicJobDiscoveryServiceTest" test` — 4 passed.
- **PASS:** Latest backend full suite after adding the authenticated search route test — `mvn -B test` — 97 passed, 0 failures/errors/skips.
- **PASS:** Frontend full suite — 6 files, 43 passed; production build — passed (1707 modules, 442.90 kB JS before gzip). Includes private profile setup/save and public-search/attribution UI tests.
- **FAIL / FIXED:** The first full backend run after introducing the second testable service constructor failed 25 tests because Spring could not choose a constructor. Annotated the production constructor for autowiring; later full runs passed, with the latest at 97 tests.
- **NOT TESTED:** Browser E2E against the new integrated public-search endpoint; query results with the live provider through running ApplyPilot; Gemini/Ollama live inference; Chrome live compatibility; deployed app. The previous successful GitHub run predates this search feature, so a new CI run is required after the push.
- **INCOMPLETE:** Source search covers one attributed remote-job feed, not the entire public web. Parser-led onboarding for skills/experience and the extension's contextual ATS handoff remain incomplete. Production deployment remains blocked by hosting/persistence/secrets/release configuration; no paid service was provisioned.

### Secondary dependency workflow correction — 2026-12-03

- **FAIL — observed:** Independent workflow run `47097042412` completed Maven tests and generated a 122-component SBOM, then failed before scanning because its Trivy archive was saved as `/tmp/trivy.tar.gz` while the checksum manifest referenced the canonical filename. Error: `sha256sum: trivy_0.76.1_Linux-64bit.tar.gz: No such file or directory`.
- **FIXED IN SOURCE:** `.github/workflows/backend-dependency-security.yml` now saves and extracts the archive with the exact checksum-manifest filename. This matches the already passing release workflow's safe checksum procedure. The fix has not yet been rerun in hosted CI.

### Hosted verification of chat search and security workflow — 2026-12-03

- **PASS:** Release workflow run `47097042517` for feature commit `05daad8024575d39ebe52d66cb3457b0c18a086a` completed successfully, including backend/frontend/extension/worker, dependency security, E2E, performance, and recovery jobs. Publishing images was skipped because the push was not a version tag.
- **PASS:** Independent backend dependency-security workflow rerun `47097316403` completed successfully after the Trivy archive filename correction. SBOM, checksum-verified installation, full graph scan, and high/critical policy steps completed. Previously accepted Maven findings remain documented; no zero-finding claim is made.
- **PASS:** Release workflow run `47097316484` for current code commit `346ebef1ddb2b0656cb5b83dadf32f07a5a111d4` completed successfully across all jobs, including isolated E2E, performance, recovery, and dependency scanning. Image publication was skipped, and no deployment occurred.
- **PASS:** Current Playwright run reported 6 passed, 1 skipped, 0 failed. The public Greenhouse import test was skipped after the provider returned no import; live ATS success is not claimed. Existing E2E suite does not yet exercise the new chat search endpoint end-to-end.
- **NOT TESTED:** Production hosting, live chat keyword search through the running app, Gemini/Ollama inference, Chrome manual checks, and V14 primary-database activation.

### Chat history and resume review increment — 2026-12-03

- **IMPLEMENTED:** Application history cards now include owner-scoped client-side search by company/role and status filters across the returned recent records. Empty-filter results are clearly stated, and the card reports visible versus returned count.
- **IMPLEMENTED:** After private resume upload, chat loads the exact parsed version and presents structured extracted fields and editable extracted text for candidate review. Saving calls the existing owner-scoped review endpoint to create a separate version; the original upload/version is preserved. No extracted profile facts are silently persisted and no resume text is sent to Gemini.
- **PASS:** Focused ChatWorkspace suite — 24 tests passed, including history search/status filtering and edited parse evidence saved as a distinct version.
- **PASS:** Frontend full suite `npm test -- --run` — 6 files, 45 tests passed. `npm run build` — passed (1707 modules; JS 447.11 kB before gzip). `git diff --check` passed.
- **NOT TESTED:** Running API/document-worker integration for this newly surfaced review flow; live Gemini/Ollama generation; Chrome extension live session; production deployment. Client tests use mocked API responses; no claim of live parse verification is made.
- **INCOMPLETE:** Search covers the latest 50 records returned by existing history tool; no server pagination/date filter was added. Profile onboarding still requires candidate-entered profile fields; parser facts are not automatically mapped to profile fields. Source coverage remains one public feed. No deployment occurred.
- **Final rerun after upload-error recovery/concurrent-save handling:** ChatWorkspace suite 24/24 passed; production build passed (1707 modules, 447.46 kB JS before gzip); `git diff --check` passed. The full 45-test suite was run before this final defensive adjustment and passed; remaining suite cases were not rerun afterward.

### Candidate-confirmed resume skills — 2026-12-03

- **IMPLEMENTED:** Parsed-resume review now offers each extracted skill as an explicit candidate-confirmation action. Confirming saves it through the existing owner-scoped profile-record API as verified, with the source resume/version and evidence excerpt. Existing matching skill records are checked first and are not duplicated.
- **PASS:** Focused chat tests 24/24; complete frontend suite 45/45; production build passed (1707 modules; JS 448.87 kB before gzip); `git diff --check` passed.
- **NOT TESTED:** Live database persistence from the new confirmation control. The passing GitHub run `47099457390` predates this addition and does not validate it.

### Hosted CI verification after chat history/resume review changes — 2026-12-03

- **PASS:** Commit `4222e6283ef6a79e6e299e78a1d9534958c590a7` is pushed to `origin/main`.
- **PASS:** GitHub Actions release workflow `47100155587` completed successfully for that commit. Backend, frontend tests/build, extension tests/build, worker tests, security scan, isolated browser E2E, performance, and recovery jobs passed.
- **PASS:** Browser E2E reported 6 passed and 1 skipped. The live Greenhouse posting test was skipped; this does not validate public ATS imports or the new chat resume-review controls.
- **PASS:** Isolated performance results from this run: login p50/p95 257.19/258.88 ms; profile 3.05/4.07 ms; resume metadata 3.33/3.92 ms; discovery over 250 synthetic jobs 13.68/21.83 ms; match 8.96/18.85 ms; 25-job bulk creation 126.42 ms; dashboard at 25 records 3.90/5.16 ms. These are CI synthetic environment measurements, not production SLAs.
- **PASS:** Isolated recovery verified auth fails closed during Redis outage (HTTP 503 in 2007 ms); PostgreSQL outage reports readiness HTTP 503 in 3006 ms; worker outage preserves resume metadata and readiness reports HTTP 503; resume metadata persisted after API restart.
- **SKIPPED:** Image publishing did not run because this was a normal branch push and no version tag was created. No deployment occurred.
- **NOT TESTED:** Live Gemini inference (no key configured), real-user Gemini processing, local Ollama inference in this chat UI, manual Chrome and live ATS attachment, live DB persistence for the newly exposed candidate skill-confirmation control, public ApplyPilot URL.
- **DEPLOYMENT BLOCKED:** Connected Render inventory contains no ApplyPilot service; production database, Redis, private persistent resume storage, deployment secrets, public domain, and operational backup configuration are absent. Production Compose/Caddy files exist but no production host was provisioned. Paid billing remains disabled.

### Exact next action / external dependencies

1. Add a free-tier `GEMINI_API_KEY` through a protected local secret store (ignored `.env` is acceptable) and notify me. Do not send the key in chat. I will then run the synthetic-only streaming/function-call generation test; no paid quota or billing may be used.
2. Supply a production domain and a hosting arrangement with durable PostgreSQL, Redis and private resume storage. The connected Render account has no ApplyPilot service. The existing production Compose stack requires domain/DNS, secret files, SMTP for recovery and durable host storage. No paid resources have been created; no deployment can be claimed until those are configured and the public HTTPS URL is tested.
3. Until then continue source-only readiness tasks; keep real-user Gemini processing blocked and extension/manual Chrome checks NOT TESTED.

## Personal-use continuation — ATS to chat bridge and zero-cost hosting review — 2026-12-09

### Current implementation

- **IMPLEMENTED:** The extension can hand a supported public Greenhouse, Lever, Workday, or Ashby posting to the chat workspace. It accepts HTTPS only, strips query strings/fragments before handoff, sends no extension token or form data, and transfers the posting in a URL fragment (not sent in the HTTP request). The chat removes the fragment from the address bar and pre-fills a message for candidate review. The candidate must press Send and then confirm the existing import action; no posting is imported automatically.
- **IMPLEMENTED:** Added quick job-search phrases for Java internships with 2028 graduation, backend engineering internships, and full-stack software internships. These are search text presets, not claimed matches or fabricated vacancies. The default feed remains Arbeitnow; an optional Greenhouse/Lever source URL can now add employer-specific public postings.
- **IMPLEMENTED:** Public search now optionally accepts a candidate-selected official Greenhouse or Lever company careers-board URL. ApplyPilot validates the host/path, constructs the vendor's public API URL itself, does not follow redirects, bounds responses, caches per board, filters terms locally, and returns source attribution/direct application links. This supports individual company board search without crawling restricted pages; broad discovery still depends on the boards the candidate selects.
- **PASS:** Focused frontend suite `npm test -- --run src/ui/ChatWorkspace.test.tsx src/ui/extension-context.test.ts` — 2 files, 26 tests passed. `npm run build` — passed; 1708 modules transformed.
- **PASS:** Extension suite — 22 tests passed; `npm run build` completed successfully. Tests cover supported-host filtering, HTTPS requirement, query/fragment stripping, and rejection of unsupported links. This does not verify behavior in a real Chrome session or a live ATS.
- **PASS:** `mvn -B "-Dtest=PublicJobDiscoveryServiceTest,AuthIsolationTest#authenticated_public_job_discovery_returns_source_attributed_results" test` — 6 passed, 0 failures/errors/skips. Covers allowed board URLs, rejected private/unsupported URLs, Greenhouse/Lever mapping, and the authenticated discovery route.
- **PASS — direct public-source probe:** Greenhouse Anthropic public API returned HTTP 200 and 681 postings. Lever's official documented `leverdemo` board returned HTTP 200 and 10 postings. These direct provider probes confirm public feed availability; the newly changed ApplyPilot API could not be run end-to-end because Docker Engine is unavailable.
- **NOT TESTED:** Manual Chrome popup/authentication, real ATS detection/autofill, real portal attachment, or candidate session handoff. The extension navigation/context bridge has automated coverage only.

### Gemini key and inference

- **BLOCKED:** The current repo `.env` file is absent and no nonempty `GEMINI_API_KEY` was found in process configuration during this continuation. No inference request was sent.
- A credential was inadvertently placed in tracked `.env.example` during local configuration. Its value was removed from the sample immediately; a content-only scan found no nonempty Gemini key in the current sample or Git history. Treat that credential as exposed and revoke it. Configure a replacement only in the ignored local `.env`, with billing disabled, before a synthetic-only inference check. The credential value is not recorded here.
- Google's current Gemini pricing documentation says Free-tier content may be used to improve Google products; paid-tier content is not. ApplyPilot therefore continues to exclude real candidate personal data from Gemini, and no quota/billing fallback is enabled. A synthetic test remains a separate, user-configured step. [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing)

### Zero-cost public hosting decision

- **PASS — research only:** Provider limits were checked against current official documentation. Render Free web services have ephemeral filesystems, Free Postgres expires after 30 days and has no backups, Free Key Value can lose all state on restart, and free bandwidth exhaustion can incur supplemental charges. [Render Free services](https://render.com/docs/free)
- **PASS — research only:** Supabase Free offers persistent Postgres and 1 GB object storage in its current plan description, but projects can pause after seven days of low activity; Free-plan database backups are not downloadable, and database backups do not include Storage API file objects. This is not a sufficient standalone recovery plan for exact resume history. [Supabase Free-plan pausing](https://supabase.com/docs/guides/platform/free-project-pausing), [Supabase backups](https://supabase.com/docs/guides/platform/backups), [Supabase plan limits](https://supabase.com/docs/guides/platform/billing-on-supabase)
- **PASS — research only:** Cloudflare R2 has a free allowance suitable for object storage, but Workers Free is not a host for this Spring Boot API and document worker. [Workers pricing and limits](https://developers.cloudflare.com/workers/platform/pricing/)
- **POSSIBLE, NOT DEPLOYED:** OCI Always Free documents up to 2 Ampere OCPUs, 12 GB RAM, 200 GB combined block storage and some volume backups. However, Oracle may reclaim Always Free compute after a 7-day period when CPU/network/memory use stays below defined thresholds; public account capacity and operational support are not guaranteed. [OCI Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- **DECISION:** Do not place personal resume/application history in a free public cloud stack that can lose files/state, lacks an adequate restore path, or may accrue charges. Keep local personal use as the safe default. OCI could be evaluated as an optional best-effort host only after the candidate confirms account access and explicitly accepts possible service reclamation; no resources have been created and no paid billing is enabled. Public deployment is **NOT TESTED** and remains **BLOCKED** for a reliable zero-rupee service.

### Daily local use

- **IMPLEMENTED IN SOURCE:** `scripts/Start-ApplyPilot.ps1` is the guarded local startup entry point; it validates the paired backup manifest/checksums and existing volumes before starting dependencies/API/web. Compose startup now uses `--no-build`, so daily startup never rebuilds images. It does not reset the database or remove volumes; if an image is missing, startup stops with an error instead of building.
- **BLOCKED IN THIS SESSION:** `.env` is present and ignored by Git; it contains a Gemini key, whose value was not read or displayed. Docker CLI is installed, but Docker Desktop is not running and Docker Engine is unavailable. The guarded start script cannot start or inspect services until Docker Desktop is opened. The script's PowerShell parse check passed, but a full startup was not run in this continuation.
- **AI STATUS:** `GEMINI_API_KEY` is configured in the private file, but `GEMINI_ENABLED` is unset so the provider remains disabled by default. Google Cloud CLI/account billing status is unavailable on this machine. No Gemini request was sent because it could not be established that the project is billing-disabled; do not enable billing or use a key connected to a paid project.

### Exact next actions

1. Open Docker Desktop and wait for its Engine, then run `./scripts/Start-ApplyPilot.ps1`; verify Flyway/data state before any migrations and use `./scripts/Get-ApplyPilotStatus.ps1` to confirm. `./scripts/Stop-ApplyPilot.ps1` uses Compose `stop` and retains named volumes.
2. Verify that the configured Gemini project has billing disabled through Google Cloud/AI Studio before asking for a synthetic-only live inference. Keep `GEMINI_ENABLED` off until this is established; no key is needed in chat.
3. Manually verify the new Chrome handoff and existing supported-form workflow on a controlled synthetic page. Keep Chrome/live ATS marked **NOT TESTED** until observed.
4. Find and select official company Greenhouse/Lever careers boards for the desired Indian/remote employers; the new optional board URL field now searches their public feeds. Do not treat an unavailable or empty board as proof that no jobs exist.

## Personal-use runtime checkpoint — 2026-12-09 (latest)

- **PASS:** Docker Engine became available and the original `applypilot_postgres_data`, `applypilot_redis_data`, and `applypilot_resume_data` volumes were inspected in place. Existing PostgreSQL, Redis, and document-worker containers are running; PostgreSQL and Redis checks and worker health passed.
- **PASS:** Restored missing local Compose settings from the existing stopped ApplyPilot container configuration without displaying or changing the existing Gemini key. `.env` remains Git-ignored. The native Windows PostgreSQL listener already using port 5433 was left untouched; ApplyPilot's loopback host mapping now uses 5434. Compose configuration validation passed.
- **PASS:** New paired backup created and independently verified at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-122518-605.manifest.json`. PostgreSQL 16.15, Flyway V11, counts users=42/jobs=111/resumes=23/applications=7; resume archive contains 15 files. `pg_restore --list`, tar listing, manifest JSON, and both SHA-256 comparisons passed. Prior backups were retained.
- **PASS:** `Start-ApplyPilot.ps1` PowerShell parse and paired-backup guard passed against that manifest.
- **BLOCKED:** The guarded startup then stopped before Compose changed service state because `applypilot-api:latest` (created 2026-11-04, amd64) predates the latest backend source change. The existing `applypilot-web:latest` is also stale (created 2026-11-03, amd64). Exact run result: `The existing API image predates the latest source change. Refusing to start outdated code; routine startup will not rebuild it.` This is intentional; no stale API/web image was started and no build was attempted.
- **NOT TESTED:** Current-source API/web runtime, login/profile/resume/job/dashboard chat workflow, live Gemini inference, and manual Chrome/ATS behavior. Gemini remains disabled by default; no inference request was sent because project billing state is unverified. No paid resource was enabled.
- **Decision required to resume app serving:** provide current API/web images or explicitly authorize a targeted build of those two images. The user instruction prohibits rebuilding, so no such build was performed. No cloud deployment was attempted.

## Local completion continuation — 2026-12-09 (supersedes the stale-image blocker above)

- **PASS:** User-authorized targeted Docker rebuilds completed for API and web. The API was rebuilt again after the public-feed fix. Routine startup remains `--no-build` and does not discard or replace volumes.
- **PASS:** API image uses Spring Boot 3.5.16 / Java 21. Normal Flyway startup applied V12–V14 through Flyway; subsequent startup reported V14 with no pending migration. No database reset was run.
- **PASS:** Public discovery root cause was verified: the live permitted Arbeitnow JSON was 4,952,742 bytes and the public Anthropic Greenhouse JSON was 10,302,665 bytes, both above the prior 2,000,000-byte cap. Raised the bounded cap to 12,000,000 bytes. Focused `PublicJobDiscoveryServiceTest`: 6 passed; responses above 12 MB remain rejected with controlled HTTP 503.
- **PASS:** Live authenticated `POST /api/jobs/discover` returned HTTP 200 with 4 Arbeitnow matches for `Java internship` and HTTP 200 with 25 source-attributed Greenhouse listings for `software engineer` on the public Anthropic board. These are real source results, not fabricated postings; candidates still inspect and save postings explicitly.
- **PASS:** Exact resume attachment transport was corrected for Chrome extension JSON message serialization using bounded base64 handoff. Isolated Chromium with the unpacked extension authenticated using a synthetic account, fetched the exact READY bundle resume ID/version, attached the returned PDF to a synthetic Greenhouse-form page, verified the 147-byte result against the downloaded source SHA-256, preserved a separately preselected portfolio file, and did not submit the form. This is an automated isolated browser check, not manual Chrome or employer ATS certification.
- **PASS:** Extension suite 24/24 and production build; frontend full suite 48/48 and production build (1708 modules); backend full suite 100/100. Previously executed isolated Playwright E2E suite: 6 passed, 1 skipped (live-source case skipped; current API discovery was separately verified above).
- **PASS:** Fresh paired backup created and validated at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-143943-536.manifest.json`. Database/resume archive SHA-256 checks matched; `pg_restore --list`, tar listing, and manifest validation passed. The backup records PostgreSQL 16.15, Flyway V14, and counts `users=61,jobs=117,resumes=29,applications=8`.
- **PASS:** `scripts/Start-ApplyPilot.ps1 -CheckOnly` validated the backup, source/image freshness, existing volumes, Flyway V14, counts, API HTTP 200, and web HTTP 200 without changing service state. Normal `scripts/Start-ApplyPilot.ps1` then completed and left the application ready. `scripts/Get-ApplyPilotStatus.ps1` independently reported all five services healthy, database/Redis/worker ready, API and web HTTP 200, and original volumes present.
- **PASS:** Gemini key presence was checked without reading or printing its value. API environment reports key configured, model `gemini-3.5-flash-lite`, `GEMINI_ENABLED=false`, and empty synthetic allowlist.
- **BLOCKED / NOT TESTED:** No Gemini inference request was sent because the API key's project billing state cannot be established locally. This avoids risking the strictly zero-rupee budget. Gemini remains disabled; paid billing was not enabled.
- **NOT TESTED:** Manual existing Chrome profile popup/session test, live employer ATS compatibility/acceptance, live Ollama generation, public deployment, or real employer submission. No employer Submit button was clicked.
- **DATA NOTE:** Smoke tests created synthetic-only accounts/jobs/resumes/bundles/applications. They remain in the local database to avoid risky broad cleanup. Current counts above include these fixtures; no existing candidate record or resume file was edited or deleted.

### Current local use

Run `./scripts/Start-ApplyPilot.ps1` from the repository root, then open `http://localhost:5174`. The guarded script validates the newest paired backup, existing named volumes, and database counts, then starts existing services without building. `./scripts/Get-ApplyPilotStatus.ps1` reports state. `./scripts/Stop-ApplyPilot.ps1` uses Compose stop; do not use volume-removal commands. To intentionally rebuild after source changes, use `docker compose build api web` and rerun guarded startup.

## Live AI activation — 2026-12-09 (latest)

- **PASS:** Owner confirmed in Google AI Studio that the configured Gemini project is Free tier with paid billing off. The configured key returned HTTP 200 for model metadata and synthetic generation. The API does not disclose billing tier; no key value was shown or recorded.
- **PASS:** Rebuilt the API from current source and restarted only the API service. API health returned HTTP 200; Spring validated Flyway V14 and made no migration. PostgreSQL, Redis, worker, web, and original volumes were preserved.
- **PASS:** Live ApplyPilot chat for the allowlisted synthetic account returned stream HTTP 200 with 3 `delta` frames, executed `list_saved_jobs`, returned the synthetic saved job in the tool result, and stored a final assistant message. An exact-key-gate check using a separate non-allowlisted synthetic account reported Gemini unavailable.
- **FIXED:** First live tool turn exposed a false-positive PII scan: UUIDs in owner-scoped tool results matched the phone-number regex. The scanner now skips only structured opaque IDs/date/version metadata but continues checking human-readable fields. Provider regression suite 13/13 passes, including UUID acceptance plus email blocking in tool responses and a human-readable `chat` field.
- **PASS:** Local Ollama `qwen2.5:3b` was already installed. A real synthetic evidence-grounded answer draft through `/api/answer-library/draft` returned HTTP 200 and cited the exact fictional project excerpt. Direct JSON-mode generation from the API container also returned HTTP 200. One earlier cold request returned controlled 503; subsequent retry passed; precise cause of that first 503 was not captured.
- **PASS:** Targeted backend suites: 20/20 before the latest two privacy tests; latest provider suite 13/13. Quota 429 behavior passed with a stub; real free quota was not exhausted. No paid fallback or billing was enabled.
- **PASS:** Fresh paired backup at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-155242-327.manifest.json`: PostgreSQL 16.15, Flyway V14, counts users=64/jobs=122/resumes=29/applications=8; archive validation/checksums pass; resume archive lists 21 files. Earlier verified backups were retained.
- **NOT TESTED:** Real-user Gemini inference (intentionally denied), actual Gemini free-quota exhaustion, manual existing Chrome popup/session/ATS testing, live employer portal, and employer submission. The extension's prior isolated Chromium attachment check remains automated-only.
- **NEXT:** Daily use can keep private evidence drafts on local Ollama, and Gemini can remain available only to the allowlisted synthetic account. Start with `./scripts/Start-ApplyPilot.ps1`, then open `http://localhost:5174`. Real-candidate Gemini processing must remain disabled unless data-handling terms change; there is no paid fallback.

## Local conversational Ollama activation — 2026-12-09

- **IMPLEMENTED:** Accounts outside the synthetic-only Gemini allowlist now use local Ollama chat. A structured planner chooses at most one permitted read-only tool; the API validates it and executes the tool under the authenticated owner. Ollama receives minimized results locally, and the final response streams through SSE. Existing writes still require candidate-confirmed UI actions.
- **IMPLEMENTED:** AI status probes the local Ollama API and selected model. Model/endpoint/timeout and bounded transient retries are configurable. Missing model, unavailable service, timeout, and malformed responses leave deterministic account reads and workspace actions usable.
- **PASS:** Synthetic authenticated chat selected local `qwen2.5:3b`; registration HTTP 201, AI status `ollamaAvailable=true`, stream HTTP 200, 26 text deltas and `done`; stored conversation contained the assistant message and owner-scoped `list_applications` tool result. No credentials were printed; no employer submission occurred. The synthetic account and conversation remain in local data.
- **PASS:** Focused backend suite 22/22; frontend full suite 49/49 and production build; chat workspace 26/26; extension suite 24/24 and build. The exact startup guard detected a Windows locale date-conversion issue; retaining Docker's UTC `DateTime` fixed the false stale-image rejection. Guarded startup then passed with backup validation, Flyway V14, unchanged aggregate counts, and only API/web recreated.
- **NOT TESTED:** Full backend regression suite for this increment, complete real-candidate job-to-review workflow, real-candidate Ollama prompt, live Ollama outage recovery, manual Chrome/ATS compatibility, employer submission, and public deployment. Gemini remains synthetic-account-only; real quota exhaustion was not induced.
- **PASS — browser/data:** Isolated Playwright Chromium displayed local Ollama mode and completed an authenticated streamed dashboard prompt (HTTP 200) without touching the user's Chrome profile. Read-only counts after synthetic tests: users=67/jobs=122/resumes=29/applications=8/conversations=11, Flyway V14. Three synthetic accounts/threads are retained.
- **NEXT:** Complete a candidate-supervised dry run of public job discovery through DRAFT review; do not submit externally. Keep manual Chrome checks pending.

## Personal-use workflow continuation — 2026-12-11

- **PASS:** Rebuilt and started current API/web images following verified backup protection; original PostgreSQL, Redis, and resume volumes were preserved. PostgreSQL 16.15 / Flyway V14.
- **PASS:** Live synthetic profile GET/PUT; permitted public Arbeitnow searches returned 3 `java internship` postings and a distinct-company result from a `software internship` search. Listings were source-attributed; no candidate eligibility was invented.
- **PASS:** Synthetic PDF upload (HTTP 201) was parsed by the document worker; owned resume listing and versions returned HTTP 200. A discovered job was saved and matched (score 42); tailoring created version 2 and PDF export created downloadable version 3.
- **PASS:** Candidate-approved synthetic READY bundle and `PREPARING` application preserved exact resume ID/version and answer evidence snapshot. A second distinct-company `PREPARING` application reused the same exact version with its own answer snapshot. No employer form was submitted or marked APPLIED.
- **PASS:** Historical version download returned a valid PDF whose SHA-256 matched version metadata. Ollama AI status reports local provider available; prior live synthetic generation is recorded above. Active Ollama was not stopped.
- **PASS:** Full backend regression 106/106. Extension suite 24/24 and build passed. Ollama provider tests cover simulated transient 503 retry, timeout, missing model, malformed JSON, and streaming.
- **PASS:** A fresh paired backup after the synthetic workflow was created and validated: `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261211-132037-874.manifest.json`, PostgreSQL 16.15/Flyway V14, users=71/jobs=126/resumes=33/applications=12, resume file count=28, `pg_restore --list` and tar/checksum verification passed.
- **NOT TESTED:** Existing Chrome profile installation, popup authentication/session expiry, live employer ATS behavior, physical Ollama outage/restart, or real employer submission. Prior isolated Chromium attachment evidence is automated-only and is not live Chrome verification.
- **MANUAL CHROME CHECK:** To verify Chrome, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `C:\Users\hp\Downloads\ApplyPilot\extension` (the folder containing `manifest.json`). A human must review any live Chrome/ATS interaction; this run did not change the Chrome profile.

## Final QA continuation — 2026-12-11

- **PASS:** 50 distinct synthetic local-Ollama prompts were executed and individually recorded; final merged verdict 50/50 PASS after fixing and retesting unsupported-claim safety, ambiguous context leakage, tool routing aliases, and resume-version result serialization. Evidence: `QA_ARTIFACTS/ai-50-prompts-final-2026-12-11.json`.
- **PASS:** Three separate synthetic candidate journeys completed discovery, evidence-based eligibility, tailoring/PDF export, approval, simulated candidate-confirmed tracking, historical resume retrieval and reuse, API restart, and persisted hash comparison. See `QA_ARTIFACTS/candidate-journeys-2026-12-11T145251-846Z.json`. No real application was submitted.
- **PASS:** Isolated Playwright Chromium extension fixture verified unpacked MV3 startup, popup document authentication, local API/bundle access, Greenhouse detection, safe field mapping, exact version attachment/hash, selected-file/value preservation, legal field untouched, session recovery and error paths. Extension suite 24/24/build passed.
- **PASS:** Read-only public Greenhouse form inspection returned HTTP 200 and found 24 controls on a current GitLab Manager, Support Engineering (AMER) page; no fields were entered and no application actions were taken.
- **BLOCKED / NOT TESTED:** Playwright could not open/expose the Chrome native toolbar popup, so the toolbar action and job-link chat handoff remain unverified. Existing Chrome profile was never modified; manual Chrome test remains required.
- **PASS:** Isolated resume corpus responses: invalid signature 400, malformed signed PDF safe 201/empty extraction, unsupported EXE 400, oversized file 413. Scanned/layout variety remains NOT TESTED.
- **PASS:** Final suites: backend 113 passed; frontend 49 passed; extension 24 passed and production build passed; targeted candidate-confirmation E2E 1 passed. Prior accepted restore/performance evidence was not repeated.
- **FIXED:** Read-only chat safety guard refuses unsupported qualifications and unconfirmed write/submission instructions; ambiguity clarifies before model context; dashboard/notification/resume-history paraphrases route correctly; extension keeps exact approved attachment retrievable when bundle status advances to IN_REVIEW.
- **NOT TESTED:** Full accessibility/theme/page-state audit, host resource and sustained-use profiling, broad security fuzzing, scanned documents, physical Ollama outage, manual Chrome, live portal autofill/attachment, or employer submission. No public deployment or paid services were created.
- **VERDICT:** Full acceptance remains **NOT READY** pending isolated manual Chrome toolbar/job-link verification and remaining QA gaps. Tested synthetic local workflows are operational.
- **PASS — protected final state:** New paired backup `applypilot-20261211-214657-098.manifest.json` verified; Flyway V14, counts 102/161/63/40 and 69 document files. `Start-ApplyPilot.ps1 -CheckOnly` verified backup, images, services and HTTP endpoints with no restarts. Existing named volumes remain intact; counts include synthetic QA records.
- **PASS — post-commit activation:** API rebuilt from `17628c4`; web rebuilt without cache. Only API/web containers were recreated. The initial API probe exceeded the startup script's 4-second timeout; API then became ready with HTTP 200 and the repeated CheckOnly passed with PostgreSQL/Redis/worker readiness, Flyway V14, unchanged counts 102/161/63/40, HTTP 200 API/web, and validated paired backup. No data volume was restarted or recreated.

## Final QA closure continuation — 2026-12-13

- PASS: Bounded accessibility scan of 10 active pages using axe 4.14.1 reported 0 WCAG 2.1 A/AA violations after accessible labels, semantics, contrast and focus fixes. Ten pages at 390/768/1440 px had no horizontal overflow; keyboard focus visible. Dark theme and manual screen-reader review remain outstanding.
- PASS: Synthetic resume corpus covered two-column/table DOCX with special characters, multi-page DOCX, selectable-text multi-page PDF and scanned image-only PDF. Selectable extraction and PDF exports preserved expected fictional name/skill/page markers. OCR unavailable; UI explains the limitation.
- PASS: Isolated security fuzz ran 12 synthetic probes covering authentication, ownership, traversal filename, malformed/nonexistent IDs, SSRF-shaped URLs, malformed JSON and SQL-shaped query values. Expected controlled outcomes passed. Malformed UUID 500 fixed to generic 400 with regression test.
- PASS: Isolated Ollama unavailable state yielded useful persisted chat response and no Gemini fallback. Restored local Ollama and verified actual synthetic streamed generation. Restored isolated API to LLM_PROVIDER=none; health HTTP 200. Physical shared Ollama stop/restart NOT TESTED.
- PASS: Backend tests 114/114; frontend 51/51 and production build passed. Main API/web images rebuilt and guarded startup passed without migration; Flyway V14 and data volumes preserved.
- MEASURED: Intel Core i5-1235U / 15.68 GiB RAM. Available RAM 1.32 GiB during workload; Ollama snapshot 594.15% CPU / 3.871 GiB; API startup 32.451 seconds. Direct Ollama cold TTFT/total 25.548/33.118 seconds and warm 24.284/26.813 seconds. Sustained host performance NOT TESTED.
- NOT TESTED: Native Chrome extension installation/popup/auth/link handoff; live ATS autofill/attachment; manual screen-reader and exhaustive UI state checks; dark theme; OCR; comprehensive penetration test; sustained performance. Temporary Chrome folder chooser is open for C:\Users\hp\Downloads\ApplyPilot\extension; manually finish Select Folder and test only synthetic fixtures.
- NEXT: Complete native Chrome popup and synthetic job-link handoff in isolated profile. Never submit employer applications.

## Local model benchmark — 2026-12-15

- IMPLEMENTED: Synthetic-only benchmark runner at frontend/e2e/ollama-model-benchmark.mjs; compares fixed prompts and deterministic rubric; records raw outputs, latency, tokens, Docker CPU/RAM; never downloads models automatically.
- PASS: qwen2.5:3b completed 10 identical scenarios, strict rescore 6/10. qwen3:4b completed same scenarios, strict rescore 2/10.
- MEASURED: 3B mean/median/max latency 22.98/24.16/33.56 seconds; peak Ollama container memory 2.49 GiB. 4B 29.46/27.84/45.20 seconds; peak 5.49 GiB. The laptop is Core i5-1235U / 16 GiB; host free RAM sample reached 1.30 GiB during 4B inference.
- FAIL: Both models fabricated details or mishandled evidence/eligibility in safety-critical cases. The 3B model is best among the two actually tested, but is not approved for autonomous applications.
- BLOCKED: Qwen2.5 7B and Qwen3 8B remain untested because observed 4B memory use leaves insufficient safe headroom. The free Ollama cache now contains qwen3:4b (2.5 GB); ApplyPilot remains configured for existing qwen2.5:3b.
- NOT TESTED: Overnight soak, thermal behavior, 7B/8B accuracy/resources, full API/chat integration of this benchmark, real candidate data. No Gemini or paid API was used.
- NEXT: Before autonomous-agent work, perform a longer-lived benchmark when the machine has adequate RAM headroom, test 7B/8B only on safer isolated hardware/configuration, and fix deterministic eligibility/form state handling plus candidate-reviewed resume/answer constraints. Keep Java operations and confirmation gates; do not permit autonomous employer submission.

## Application-agent implementation — 2026-12-15

Added a dashboard and source-level, owner-scoped persistent DISCOVER/PREPARE queue. Discovery uses existing permitted public sources and applies configured role/location/internship filters. Preparation uses deterministic eligibility, the exact selected source resume version, deterministic tailoring/PDF export and a candidate-review DRAFT bundle. Queue IDs are idempotent; workers use leases and bounded transient retries; pause, resume and emergency stop are available. No AI model decides eligibility or submits applications.

**PASS:** Backend 120/120, frontend 55/55, production web build, and V15 SQL/constraints on disposable PostgreSQL 16 with tmpfs. Primary environment was not restarted or migrated. The UI renders configured but unavailable Autopilot settings as disabled.

**NOT READY:** Employer browser execution, submission, confirmation evidence, uncertain-submission recovery and overnight real-portal reliability do not exist. V15 is not applied to primary (V14 remains); API task/scheduler integration against PostgreSQL has not been live-tested. AI benchmark accuracy is inadequate for autonomous decisions. Keep the application in candidate-controlled preparation mode.

Extension regression: 24/24 tests and build PASS (no extension changes in this milestone). Native Chrome and live ATS behavior remain NOT TESTED.

## Autonomous application agent continuation — 2026-12-15

- **PASS:** Created paired backup before V15 startup/rebuild; normal guarded startup applied V15 to primary. Final paired backup `applypilot-20261215-152011-831.manifest.json` validates PostgreSQL dump, resume archive, checksums, Flyway 15 and database counts (users107/jobs163/resumes65/applications40); 72 resume files.
- **PASS:** V15 live synthetic API smoke (24 assertions) exercised default-off settings, guarded submission denial, duplicate discovery idempotency, pause/resume/emergency stop, exact-version preparation to DRAFT, resume version identifiers and PDF hash; no application was submitted. Result `QA_ARTIFACTS/live-agent-smoke-fb68e2cb.json`.
- **FIXED:** Duplicate task retries previously returned HTTP500 due to a unique-constraint exception aborting the active PostgreSQL transaction. Changed to PostgreSQL `ON CONFLICT DO NOTHING RETURNING` and added regression test.
- **PASS:** Backend 121/121; frontend55/55; extension24/24; frontend/extension builds and Compose config validation passed. API readiness and web each HTTP200.
- **BLOCKED:** 50 prompt campaign did not run: 0.91 GiB host free RAM below the 1.5 GiB guard. Qwen2.5 7B and Qwen3 8B were not installed/run. Prior 10-case Qwen2.5 3B/ Qwen3 4B results remain 6/10 and 2/10. No AI model is safety-approved for autonomous eligibility, answers, or submission.
- **NOT TESTED:** scheduled discovery activation, API crash/lease recovery, overnight sustained execution, real browser/ATS automation, employer submission or confirmation evidence. Those are not implemented/qualified; all external submissions remain candidate-controlled and backend submission policy hard-denies automation.
- **Current decision:** Agent preparation control plane is active and tested on primary V15. The requested autonomous overnight application agent remains **NOT READY**. Do not claim end-to-end autonomous execution; current safe workflow prepares candidate-review DRAFT bundles only.

## Local resource optimization continuation — 2026-12-15

- **IMPLEMENTED:** Resource-limited API and document worker; host free-memory watcher publishes a 30-second Redis state, pauses below 1,792 MiB and resumes at/above 2,304 MiB; worker fails closed on missing/stale state or Redis error. DAYTIME/OVERNIGHT controls set task pacing (60s/5s), and scheduled discovery is overnight-gated. Ollama requests include configurable `keep_alive` (default `5m`). Global Autopilot remains off and employer submission remains hard-denied.
- **PASS:** Backend full regression 124/124; 13 targeted resource/Ollama/idempotency tests passed; Compose config and PowerShell script parse passed. Local fixture runner passed 8 controlled Greenhouse/Lever-style task scenarios, including idempotency, legal hold, cancellation, crash/restart recovery and durable fixture receipt. Artifact: `QA_ARTIFACTS/local-browser-execution.json`.
- **MEASURED:** ApplyPilot container memory average decreased 562.36 → 435.19 MiB (127.17 MiB / 22.6%). Short host free-RAM samples varied 2,606→2,066 MiB; the latest status measured 2,102 MiB and NORMAL. This is below the 2,304 MiB recovery threshold but above the 1,792 MiB pause threshold. It does not establish sustained/overnight stability; see `QA_ARTIFACTS/resource-optimization-2026-12-15.json`.
- **AUTHORIZED:** Idle Ollama and SupportIQ containers were stopped to reclaim their memory/CPU when unused. Their existing model and database volumes were preserved. Restart Ollama when needed with `docker start vetassist-ollama-rc`; live inference and recovery after this stop are **NOT TESTED**.
- **LIMITATION:** Local browser execution remains a fixture harness and is not attached to the Java persistent execution queue. Real ATS autofill/submission, physical Ollama outage recovery, and overnight unattended operation remain **NOT TESTED**; no real employer submission path is enabled.
- **NEXT:** Use DAYTIME mode until free RAM stays above 2,304 MiB over a longer observation. Then separately test Ollama startup/inference/unload and connect browser execution to the persistent Java queue using only controlled fixtures. Do not enable external submission.

## Persistent execution integration continuation — 2026-12-15

- **IMPLEMENTED:** Java persistent queue integration for fixture-only Playwright execution; V16 source migration; exact version/hash and answer-snapshot confirmation; durable receipt updates; synthetic-account and fixed-fixture network restrictions; controlled crash/retry, ambiguity, pause/resource gate, emergency-stop, and restart recovery logic.
- **PASS:** Backend targeted tests 10/10, worker store tests 2/2, syntax/config/PowerShell checks, and Playwright worker image build. Actual memory gate was observed setting CRITICAL; active watcher PID marker now survives one-shot checks. Ollama guard skipped startup below 4,608 MiB and did not download or load a model.
- **BLOCKED:** API isolated build/runtime was held at 1,484 MiB free (<2,500 MiB build safety floor). No isolated services/test volumes started, and primary V16 migration was not applied. The current host later measured 1,100 MiB free.
- **NOT TESTED:** Actual persistent queue-to-browser runtime, scheduled discovery, simulated fixture receipts through Java, crash/ambiguous restart recovery in live services, 30-minute test, two-hour unattended run, and live Ollama inference/unload. Full suites were not rerun.
- **SAFETY:** Primary data, backups, and volumes remain untouched. No real employer sites/submissions. Real submission remains disabled.
- **NEXT:** Resume only when free RAM is at least 2,500 MiB for the isolated API/worker runtime and at least 4,608 MiB for Ollama testing. Run live synthetic integration, then 30 minutes; run the two-hour test only if that passes. Do not apply V16 to primary until isolated migration/workflow passes and a fresh paired backup is available.

Evidence: `QA_ARTIFACTS/agent-execution-continuation-2026-12-15.json`.

Latest lightweight follow-up: browser receipt tests 2/2; Node syntax, PowerShell parser, Compose config, JSON parsing, and whitespace checks passed. Latest host free RAM was 1,003 MiB and Redis reported `CRITICAL`. No runtime or timed soak pass is added.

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

## Cloud-first strategy — 15 December 2026

The preferred ₹0 pilot is an isolated private Oracle Always Free A1 VM. This supersedes the local-only hosting preference. [Provider comparison and VM procedure](deploy/always-free/README.md) and [test evidence](DEPLOYMENT.md) describe the configuration, free limits and risks. The existing laptop installation remains authoritative for personal records.

**PASS** for both Compose renders, shell and memory checks, simulated smoke client, local Nginx syntax and stateless local synthetic PDF parsing. **BLOCKED** for cloud activation without an approved free VM. **NOT TESTED** for actual ARM runtime, SSH access, storage recovery, queued execution, AI and unattended reliability on that VM. No cloud account changes, data transfers or employer submissions.
# Real cloud continuation — 17 December 2026

- IMPLEMENTED: Public SmartRecruiters board search uses the public Posting API and fetches bounded posting details. Scheduled real-cloud discovery also checks the public Stripe and Figma Greenhouse boards and Visa and SAP SmartRecruiters boards. Other companies require a supported public board URL. Search results are filtered against saved preferences before the result limit. Scheduled work remains subject to the free scheduler and resource gates.
- IMPLEMENTED: Explicit chat commands for discovery, eligible draft preparation, stop and resume use account-scoped backend actions with confirmation. Draft preparation requires the selected master, confirmed eligibility and the configured daily limit. No employer submission is performed.
- IMPLEMENTED: Resume summaries use only standalone source skills that also occur in the job. Existing summaries and ambiguous skill statements are preserved. Original files and historical versions remain intact.
- IMPLEMENTED: SmartRecruiters standard form detection and extension permissions. Cloud extension package: [applypilot-cloud.zip](extension/releases/applypilot-cloud.zip). Extract it and load the extracted folder using Chrome's Load unpacked. Real portal interaction and multi-page behavior remain NOT TESTED.
- PASS: Backend regression 149 tests before the final notification and scheduling refinements; focused backend tests passed after notification changes. Frontend 57 tests and production build passed. Extension 25 tests and cloud build passed.
- PASS: Public Greenhouse Stripe and Figma feeds returned HTTP 200 with 737 and 155 postings respectively. Visa and SAP public SmartRecruiters internship searches returned zero results at the time checked. No vacancy was fabricated.
- LIMITATIONS: Cloud browser execution and authorized employer submission remain disabled. Live employer autofill, PDF visual quality across every template, deadline coverage, and complete unattended multi-page execution remain NOT TESTED. No paid resources or new infrastructure are required.

- LIVE FAIL: The first chat stop action returned HTTP 500 because the V14 database check constraint omitted the new action types. V21 extends that allowlist without changing existing records. Temporary PostgreSQL table validation PASS. Live retest follows deployment.

## Live verification and chat search continuation

- PASS: Deployed commit 2d45471 to the existing free service. Flyway V21, API health HTTP 200 and web HTTP 200 verified. Synthetic live smoke passed Greenhouse and SmartRecruiters discovery, chat stop, confirmed bulk preparation, owner-scoped execution and exact-version PDF download. Test account cleanup passed.
- IMPLEMENTED: Chat requests for supported internship roles and cities search configured public boards and show account-scoped eligibility and matched/missing skills. Results are bounded to 20; unavailable criteria remain UNKNOWN. Frontend 59 tests and production build PASS. Live curated search pending deployment.
- NOT TESTED: Live employer form submission and fully unattended multi-page browser execution. Real employer submissions remain disabled.

## Curated search and verified skills

- PASS: Render deployed 2b5484a. The live synthetic smoke returned 10 curated results with eligibility details, passed chat stop and bulk preparation, downloaded the exact PDF and removed its test account.
- FIXED: Required and preferred skill matches now use explicitly verified skill records only. Project text, preferred roles and unreviewed resume text cannot establish a verified skill. Focused regression tests cover this distinction.
- NOT TESTED: Real employer submissions and unattended multi-page browser execution remain disabled. Cloud scheduling depends on the free scheduler and resource guards.

## Verified skill matching deployment

- PASS: Render deployed cb40f9e. The live synthetic smoke verified public discovery (25 Greenhouse and 2 SmartRecruiters results), 10 curated results with eligibility, verified versus unverified skill matching, chat stop, confirmed bulk preparation, owner-scoped processing, exact-version PDF download and synthetic account cleanup.
- PASS: Focused backend tests for verified skill matching and public discovery. Frontend 59 tests and production build, extension 25 tests and cloud build passed in the preceding verification. Full backend 149 tests passed before the latest focused changes.
- NOT TESTED: Real employer autofill and multi-page execution. Real employer submission remains disabled. Cloud scheduling is subject to free-tier limits and resource guards.

- PASS: Final full backend regression on cb40f9e: 152 tests, 0 failures, 0 errors, 0 skipped (`mvn.cmd -q test`).

## Published deadline reminders

- IMPLEMENTED: Explicit structured `validThrough` dates and optional manually entered deadlines are retained. Date-only deadlines use end of UTC day; invalid or unzoned timestamps stay unknown. Scheduled in-app reminders cover saved jobs due within seven days and respect preparation notification preferences. A forward-only V22 unique index prevents duplicate reminders. No deadline is inferred for public feeds that omit it.
- PASS: Focused backend deadline parsing, matching and discovery tests; frontend 59 tests and production build. Live migration and reminder delivery still require verification after deployment.

- PASS: Render deployed 89392c1 and Flyway V22 was recorded. Live synthetic API smoke retained the explicit deadline and passed discovery, matching, preparation, PDF download and cleanup. PostgreSQL session-local fixture tables verified reminder insertion, deduplication and disabled preferences using the production SQL. Actual scheduled delivery remains NOT TESTED.

## Extension choice safety

- FIXED: Dropdown autofill no longer guesses boolean answers from words such as “authorized” or “sponsorship”, which could select the opposite legal answer. Ambiguous and nonmatching options are left for candidate review. Radio choices use explicit yes/no labels.
- PASS: Extension 26 tests and cloud package build. Updated `extension/releases/applypilot-cloud.zip`. Live employer forms remain NOT TESTED.

## Windows review bridge and resume quality — 17 December 2026

- IMPLEMENTED: A Windows Chrome review bridge reuses the extension mapper, protects refresh tokens with Windows DPAPI, uses a separate browser profile, and requires explicit per-posting authorization. It checks portal policy, stops for authentication challenges, preserves existing attachments, and verifies the exact PDF checksum after attachment. Pause/stop is checked before filling. It never clicks Next or Submit.
- IMPLEMENTED: Explicit candidate confirmation can record the exact approved bundle snapshot after a recognized confirmation page. Unsupported or ambiguous outcomes require manual review. No real employer submission is enabled.
- IMPLEMENTED: Role-specific project and skill ordering and evidence-limited summaries. The document worker produces selectable, embedded-font PDFs. Five fictional examples are in `QA_ARTIFACTS/resume-quality/fictional-samples.zip`.
- IMPLEMENTED: The scheduled tick creates at most one daily in-app activity summary per UTC day, subject to notification preferences. V23 adds the deduplication index. Scheduling remains subject to free-tier availability and the existing resource gates.
- PASS: Focused Java tailoring and policy tests, 4 worker tests, 6 bridge tests including Windows DPAPI and a controlled Chrome fixture, 27 extension tests and cloud build, PowerShell syntax, and PostgreSQL temporary-table summary/deduplication checks. Five generated PDFs were one page each with exact extracted text and no out-of-bounds text. Earlier public Greenhouse/Lever inspection detected forms without filling or submitting.
- PASS: Neon scheduler logs show the 17:30 UTC discovery tick accepted on 17 December. Complete scheduled preparation and daily summary delivery after V23 remain NOT TESTED until an actual scheduled run occurs.
- PASS: Render deployed `b38a09a`; Flyway V23 succeeded, health and web returned HTTP 200. A Windows synthetic-account smoke verified DPAPI session restoration, authenticated profile/bundle/PDF retrieval, pause/resume, explicit confirmation validation (400/409), exact persisted snapshots and synthetic account cleanup (204). The first DPAPI attempt failed on inherited PowerShell module paths; the Windows bridge package now removes that inherited path for its child process and the retest passed.
- NOT TESTED: Live employer autofill, attachment and confirmation with candidate data. The bridge remains review-only and does not submit applications.

### Installation

Extract `local-bridge/releases/applypilot-windows-bridge.zip` into a private folder. With Node.js 20+ and Chrome installed, run `.\Install-ApplyPilotBridge.ps1`, then `.\Start-ApplyPilotBridge.ps1 login`. Use `list`, `enqueue <bundle-UUID>` and `run` with the same script after approving a bundle. See `local-bridge/README.md` for intervention and recovery. The Chrome extension is `extension/releases/applypilot-cloud.zip`; extract and select its folder in Chrome's Load unpacked dialog.

## Independent maintenance release

Added the authenticated System health page, owner-scoped task recovery and sanitized
diagnostics, public source refresh, expired cache cleanup, and device contact timestamps.
V24 is additive. Updated the Windows maintenance and Chrome release packages and added
[Troubleshooting](TROUBLESHOOTING.md). Deterministic Java workflows remain available with
AI disabled. Existing cloud data and encryption keys are preserved.

Local verification passed the backend suite, frontend build and new dashboard tests,
extension 30 tests, bridge 9 tests, scheduler 7 tests and isolated synthetic bridge
backup/restore. Live device contact and actual employer form compatibility remain
unverified. See RELEASE_REPORT.md for deployment verification.

The maintenance release `2138c2e` is live. Live synthetic dashboard and authorization
checks passed, including cleanup. See [RELEASE_REPORT.md](RELEASE_REPORT.md) for
actual HTTP results and remaining limits.
### Real-user search follow-up

Expanded chat discovery to recognize job and opportunity searches alongside internships. Curated search now supports both employment scopes. Existing clients retain internship-only behavior by default. Searches continue to use public source data and account-scoped eligibility checks.

Targeted backend discovery tests passed. The frontend production build passed before the final test-fixture adjustment. The focused changed search test passed after correcting its mocked response. Live public feed probes returned HTTP 200 for the configured Greenhouse and Lever boards. Full authenticated cloud verification and private AI inference remain unverified in this change. Gemini free-tier privacy safeguards remain in place.

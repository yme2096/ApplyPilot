# ApplyPilot Certification Vault — Implementation Report (2026-11-05)

## Implemented

- Extended the existing certification model and table with expiry, credential ID, candidate-provided issuer/Credly links, score/result, candidate self-attestation, reminder intervals, private PDF metadata, scan state and soft archive support.
- Added authenticated, owner-scoped CRUD/archive and PDF upload/download endpoints. Upload limit is 10 MiB; validation checks PDF signature and EOF marker and calculates SHA-256. A modular malware scanner hook is present, but the default status is `NOT_CONFIGURED`.
- Added expiration statuses, search/filter, default 90/30/7-day deduplicated in-app reminders, a global preference, resume export evidence, and candidate-approved immutable bundle/application metadata snapshots.
- Added responsive vault interface and certification-related backend/frontend tests.

## Verification results

- **PASS:** Backend main-source Maven compile.
- **PASS:** Backend full test suite: 76 tests, 0 failures, 0 errors, 0 skipped.
- **PASS:** Frontend suite: 5 files and 24 tests.
- **PASS:** Production build after correcting an accidental leading `+` in the mobile CSS media rule; final build result is recorded in this report after the build process completes.
- **BLOCKED:** Flyway V12 was not applied to the primary PostgreSQL database. No primary DB restart, migration, record modification or volume change was performed. Live routes, PostgreSQL persistence, reminder behavior and migrated compatibility remain unverified.
- **NOT TESTED:** Malware scanning, issuer or Credly verification, real candidate certificate uploads, live owner isolation, actual database reminder delivery, and browser visual/screen-reader review.

## Add the candidate's four existing certifications

Once V12 is safely activated through the normal Flyway/API startup path:

1. Open **Certification Vault** and add one record for each credential.
2. Enter the credential's exact name, issuing organization and issue date. Leave expiration blank only if the credential has no expiry.
3. Add credential ID and score/result if shown on the certificate. Add issuer verification or Credly links only if available; these remain candidate-provided links.
4. Attach the corresponding PDF to that specific record and confirm the displayed filename and expiration badge.
5. Mark the candidate review checkbox only after comparing the saved details with the original credential.
6. Select relevant records when exporting a resume or creating a preparation bundle, review the saved snapshot, and explicitly approve it. ApplyPilot does not submit certificate PDFs to employers automatically.

No certificate records or candidate files were created, altered, or uploaded in this implementation pass.
- **PASS:** Final `npm run build` completed successfully after removing the stray CSS diff marker; Vite transformed 1,705 modules and emitted production JS/CSS assets without warnings.

## Full production-completion continuation — 2026-11-06

### Delivered and verified

- Added a separate production Compose profile with Caddy TLS ingress, private PostgreSQL/Redis/API/worker networks, persistent private storage, required configtree secrets, resource/process limits, bounded log rotation, and immutable image-reference requirements. Synthetic-only Compose config validation passed. The profile is **NOT DEPLOYED**.
- Added an authenticated anonymous liveness endpoint `/api/live` distinct from readiness `/api/health`, a frontend `/healthz`, controlled document-worker errors for malformed PDFs, and four worker unit tests.
- Extended release CI so publishing is gated by backend/frontend/extension/worker tests, isolated E2E/performance/recovery, Maven Trivy policy, Python pip-audit, and frontend/extension npm audit. Workflow YAML parses locally. GitHub-hosted workflow execution and artifacts are **NOT TESTED**.
- Added a responsive browser E2E for Certification Vault. Isolated current-source API validation at Flyway V12 passed; create/list/deduplication, owner-denied metadata and file access, invalid dates, PDF validation, private upload/download, signature, and SHA-256 passed. Primary schema remains V11 and was not changed.
- Fixed the isolated recovery harness cold-start timeout and partial-result reporting. Its seven recovery checks passed after change.
- Updated worker dependencies after a completed `pip-audit` initially found 26 advisories in old `python-multipart`/Starlette versions. FastAPI 0.162.0, Starlette 1.10.0, and python-multipart 0.0.33 pass worker tests and current `pip-audit` with no known findings. The machine-readable report is under ignored `security-reports/`.
- Verified actual ApplyPilot answer generation through the existing local Ollama provider against a fictional resume in the isolated E2E database. `qwen2.5:3b` returned an answer citing the exact version and evidence. Missing evidence returned 400; an unsupported-claim prompt returned 422. The model was already present; no model was downloaded. Normal AI behavior remains disabled by default.

### Current test evidence

| Check | Result |
|---|---|
| Backend `mvn -B test` | PASS — 77 tests, no failures/errors |
| Frontend Vitest | PASS — 24 tests; production build PASS |
| Extension Vitest/build | PASS — 20 tests; build PASS |
| Worker unit tests/current image | PASS — 4 tests; image built and healthy |
| Playwright isolated E2E | PASS — 7/7 |
| Isolated recovery | PASS — 7/7 against updated worker; Redis 503 in 2.076 s, PostgreSQL readiness 503 in 3.134 s |
| Synthetic 250-job performance | PASS — measured; see `PHASE_TEST_REPORT.md` for p50/p95 and throughput |
| Frontend/extension npm audit | PASS — zero findings each |
| Worker pip-audit | PASS after update — no known vulnerabilities |
| Maven Trivy | ACCEPTED RISKS — 2 Critical-classified Spring MVC findings remain; full raw report unchanged |
| Production Compose config / workflow YAML parse | PASS with synthetic config; no service deployment |

### Not complete / release blockers

- Production deployment requires an approved hosting provider/account, domain/DNS/firewall, immutable Caddy/PostgreSQL/Redis digests, private production secrets, SMTP relay, encrypted off-host backup destination, monitoring/alert contact, and authorized release/migration window.
- The primary PostgreSQL database remains V11. V12 was verified only in isolated E2E. Applying V12 to primary requires the guarded verified backup procedure and authorized maintenance window.
- Full ASVS 5.0 control-by-control assessment, independent penetration test, base-image scan, full paired database+resume restore, automated encrypted off-host backups, monitoring/alerting, malware scanning, production load testing, and hosted CI run remain NOT TESTED or NOT IMPLEMENTED.
- Phase 3 real Chrome popup/auth, ATS compatibility, and actual attachment remain NOT TESTED. Actual-device and screen-reader evaluation remains NOT TESTED. SMTP delivery remains unconfigured.

**Final assessment:** the local software and isolated test gates are materially more complete, but ApplyPilot is **NOT production-ready** and Phase 5 remains **IN PROGRESS**. The next safe milestone is an approved deployment target and operations/security plan, followed by a verified paired backup/restore and authorized V12 migration; do not deploy against the existing primary volumes.

## Chat-first completion checkpoint — 2026-12-03

**Implemented:** Persistent chat UI and V13 API/schema; owner-scoped read-only profile/resume/saved-job/application tools; interview-preparation generation UI/routes retired without deleting historical records. Existing manual product screens are retained.

**Verified:** Backend 79 tests, frontend 23 tests and production build passed. Isolated PostgreSQL 16.15 applied V13 normally; synthetic chat create/send/read worked, `list_resumes` execution persisted, other-account access returned 404, API health returned 200, and synthetic rows remained after an API container restart.

**Not complete:** Chat does not yet use Gemini or provide streaming, file attachments, onboarding, or write operations. Gemini is intentionally not configured: free/unpaid Gemini data terms are unsuitable for candidate personal information in the absence of a provider/privacy arrangement. Primary V13 activation and public hosting were not tested. Chrome checks remain NOT TESTED. ApplyPilot is not production ready.

**Next task:** Agree on a provider/data-handling approach that protects candidate personal data; then implement a guarded provider abstraction and chat tool/action orchestration with confirmation, add end-to-end tests for the complete discovery-to-history workflow, validate against isolated infrastructure, and configure authorized hosting before claiming deployment.

## Local personal-use checkpoint — 2026-12-09

The local PostgreSQL/Redis/document-worker services and original volumes remain intact. A current paired backup was verified: PostgreSQL 16.15, Flyway V11, 42 users, 111 jobs, 23 resumes, 7 applications; the paired resume archive lists 15 files. The startup script checks this backup successfully but refuses stale application images. `applypilot-api:latest` is dated 2026-11-04 and `applypilot-web:latest` 2026-11-03; neither was started. Docker Compose is configured to start without building, consistent with the user's no-rebuild instruction.

**Verdict:** Local database/document services are preserved and backed up; the complete application is not currently available because current-source API/web images are missing. No cloud resources or paid services were created. Next action: provide current API/web images or explicitly authorize building only those two images. Gemini inference remains disabled/not tested; Chrome manual integration remains not tested.

## Superseding local completion report — 2026-12-09

The stale-image blocker above was resolved after the user explicitly authorized targeted builds. ApplyPilot is running locally at `http://localhost:5174` with API at `http://localhost:8081`; guarded startup and status checks passed. PostgreSQL 16.15 is at Flyway V14 with original PostgreSQL, Redis, and resume volumes preserved. Current synthetic-inclusive counts are users=61/jobs=117/resumes=29/applications=8. A new paired backup was validated at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-143943-536.manifest.json`.

Public job search now returns live source-attributed results from Arbeitnow and an official Anthropic Greenhouse board. A live authenticated smoke check returned 4 and 25 results respectively. The previous HTTP 503 cause was an overly restrictive 2 MB source cap; the implementation now keeps a 12 MB ceiling, covered by tests.

The MV3 extension exact-version attachment path passed an isolated Chromium check using synthetic data: the READY bundle's version 1 PDF was attached and SHA-256 verified; an unrelated selected file was preserved; no employer form was submitted. Backend tests passed 100/100, frontend tests 48/48 with production build, and extension tests 24/24 with build. The isolated Playwright suite previously passed 6 tests and skipped 1 live-source case; the source endpoint was independently tested live after the fix.

**Remaining limits:** Gemini API key presence is confirmed without disclosure, but `GEMINI_ENABLED=false` and its synthetic allowlist is empty. Live inference remains **BLOCKED / NOT TESTED** because the Google project billing state cannot be confirmed as free. Manual verification in the existing Chrome profile, real employer ATS acceptance, live Ollama generation, public deployment, and real application submission remain **NOT TESTED**. Paid billing was not enabled. Synthetic smoke records remain; no real candidate data was modified or deleted. ApplyPilot is operational for local personal use, but this report does not certify production readiness.

## Latest AI and local personal-use update — 2026-12-09

The owner confirmed the configured Gemini project is Free tier with paid billing disabled. The same configured key successfully retrieved Gemini model metadata and generated synthetic content without exposing the key. ApplyPilot's guarded synthetic chat stream returned HTTP 200, produced three incremental text events, executed the owner-scoped `list_saved_jobs` tool, and completed a final answer. The PII scan's UUID/phone false positive was fixed and its focused regression tests pass 13/13. A non-allowlisted synthetic account remained disabled. A real free-tier quota was not consumed; simulated 429 handling reports quota exhaustion and never falls back to paid APIs.

Local Ollama `qwen2.5:3b` was already installed. Actual JSON generation and ApplyPilot's evidence-grounded answer draft both passed with synthetic content; the latter returned HTTP 200 and cited the exact evidence excerpt. One first API draft attempt returned a controlled 503, and later retry passed; its exact transient cause was not captured. No real resume content was sent to Gemini or used in this test.

A fresh verified pair is `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-155242-327.manifest.json` (PostgreSQL 16.15, Flyway V14, users=64/jobs=122/resumes=29/applications=8, 21 resume files). Existing volumes and backups remain intact. Phase 3 manual Chrome-profile/live ATS checks and public deployment remain **NOT TESTED**. ApplyPilot remains local personal-use software and is not certified production-ready.

## Local conversational Ollama update — 2026-12-09

**IMPLEMENTED:** Non-Gemini accounts now use local `qwen2.5:3b` chat with a structured read-only tool planner, owner-scoped server execution, minimized tool results and SSE streaming. Writes remain candidate-confirmed. AI status checks the installed model, and bounded retry/timeout settings are configurable. No cloud fallback or model download is used.

**PASS:** Focused backend tests 22/22; ChatWorkspace 26/26; frontend production build; extension tests 24/24 and build. Fresh synthetic account registration returned HTTP 201; local Ollama status was available; authenticated chat returned HTTP 200, emitted 26 deltas and `done`, persisted the response, and executed `list_applications`. The startup script's locale-sensitive Docker timestamp conversion was fixed; guarded start passed with Flyway V14 and counts unchanged. No real candidate record or employer application was altered.

**NOT TESTED:** Full suites for this increment, a complete real-candidate journey, actual candidate-content inference, live Ollama outage recovery, manual Chrome/ATS, employer submission, public deployment. No paid billing was enabled; Gemini quota exhaustion was not induced.

**PASS — isolated browser/data:** Playwright Chromium showed the local Ollama chat mode and completed an authenticated dashboard stream (HTTP 200) without touching the existing Chrome profile. Post-test database counts are users=67, jobs=122, resumes=29, applications=8, conversations=11 at Flyway V14. Three synthetic accounts and chat threads created during this verification remain; existing candidate records and resume files were preserved.

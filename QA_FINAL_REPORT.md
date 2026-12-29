# ApplyPilot Startup QA and Release Acceptance Report

Date: 2026-12-11
Scope: Existing local installation, isolated synthetic E2E/recovery/performance stacks, prior valid live API/AI evidence reused where code and configuration were unchanged. No real employer application was submitted, no paid billing was enabled, no personal Chrome profile was modified, and no primary database/Redis/resume volume was reset.

## Executive verdict

**Full QA acceptance: NOT READY.** The requested 50-prompt Ollama campaign and three full synthetic candidate journeys are now executed and passed after fixes/retests. The tested local workflows are operational. Isolated extension workflows passed on Playwright Chromium fixtures, and a public Greenhouse form was inspected read-only. Native Chrome toolbar popup/job-link handoff remains blocked in automation and manual Chrome use remains NOT TESTED. Accessibility/theme coverage, scanned/layout resume quality, host resource/sustained use, and broad security fuzzing remain incomplete. No employer submission was made.

**Limited local personal-use workflows: operational within tested scope.** Local web/API and existing services were running; synthetic real-job discovery, resume customization/export, exact resume-version application preparation, Ollama/Gemini evidence from prior live runs, automated E2E, and failure recovery have passing evidence. Candidate must review all generated documents and application answers and submit manually on employer sites. This is not a claim of universal ATS compatibility or commercial production readiness.

## Test totals

Previously accepted automated baseline: **197** unique cases (196 passed, 1 skipped, 0 failed). This continuation added backend `mvn -B test` (**113 passed, 0 failed/errors/skipped**), frontend (**49 passed**), extension (**24 passed** plus production build), and one focused Playwright chat action test (**1 passed**). It also executed 50 distinct Ollama prompts (final retest verdict 50/50 PASS), three isolated synthetic journeys, four document corpus cases, and isolated extension/browser scenarios with native toolbar action separately BLOCKED. Counts are not combined into a misleading suite total.

| Suite | Actual result |
|---|---|
| Backend `mvn -B test` (Java 21 / Spring Boot 3.5.16) | Latest: 113 passed, 0 failed, 0 errors, 0 skipped (baseline run: 106 passed) |
| Frontend `npm test -- --run` | 7 files, 49 passed |
| Extension `npm test -- --run` | 24 passed; production build passed |
| Worker `python -m unittest -v test_app` in read-only, network-disabled helper | 4 passed |
| Isolated Playwright `npm run test:e2e` | 6 passed, 0 failed, 1 skipped. The Greenhouse live-source scenario skipped because the public posting was unavailable/no import returned; no live import success claimed for that scenario. |
| Targeted mobile Applications E2E retest | 1 passed after CSS fix |
| Isolated recovery `npm run test:recovery` | 7 passed |
| Frontend production build | Passed; 1708 modules, emitted JS 450.57 kB (136.11 kB gzip) and CSS 38.36 kB (9.16 kB gzip) |
| Primary web image build / activation | Passed; only web service recreated; configured `http://localhost:5174/` returned HTTP 200 |

The Playwright E2E stack used its separate `applypilot-e2e-*` database, Redis, and resume volumes. No primary data was used for those scenarios.

## Completed evidence

- **Live personal workflow (synthetic account): PASS.** Profile GET/PUT; permitted public Arbeitnow discovery; synthetic PDF upload and document-worker extraction; job save and explainable match; resume tailoring (v2), PDF export (v3), valid `%PDF-` download with SHA-256 matching version metadata; approved READY bundle; two separate PREPARING application records with the exact resume ID/version and individual answer snapshots. No employer site was opened and neither application was marked APPLIED.
- **Application data persistence/history: PASS on three synthetic journeys.** Three separate synthetic accounts completed discovery, eligibility analysis, tailoring/export, approved bundle creation, simulated candidate-confirmed history, exact version lookup/reuse, API restart and hash verification. All recorded file hashes matched after edits, reuse, and restart. No external application was submitted. See `QA_ARTIFACTS/candidate-journeys-2026-12-11T145251-846Z.json`.
- **AI quality: PASS on final retest set.** Fifty distinct local Ollama prompts used synthetic candidates. Each final artifact record includes prompt/expected/actual/verdict and backend assertions; 50/50 final verdicts PASS after targeted defect fixes and retests. Gemini was not used for this campaign; prior authorized synthetic Gemini evidence remains in `PHASE_TEST_REPORT.md`. A physical Ollama outage was not induced.
- **E2E user workflows: PASS in stated scope.** Registration/profile/session refresh/logout; responsive app workflow; resume upload/correction/matching/bulk review/ownership; application tracking/follow-ups/preferences/notifications; Certification Vault private PDF checks. The prior live-source import E2E remained skipped. This continuation's separate read-only public Greenhouse inspection succeeded.
- **Recovery: PASS.** Seven isolated recovery cases: registration; Redis outage caused login to fail closed with HTTP 503; PostgreSQL outage gave readiness HTTP 503; worker outage preserved resume metadata and readiness reported 503; metadata survived API restart. E2E services were restored by the harness. No primary services were fault-injected.
- **Paired restore: PASS.** `scripts/Test-PairedBackupRestore.ps1` restored the existing verified dump and resume archive into newly created isolated QA volumes. Restored PostgreSQL 16.15 / Flyway 14 and counts users=71, jobs=126, resumes=33, applications=12. All 28 expected files had matching relative paths, sizes, and SHA-256; original resume volume reported unchanged. Manifest: `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261211-132037-874.manifest.json`.
- **Restore drill retention note.** Successful volumes retained: `applypilot-qa-restore-pg-20261211080724-db9ff10f` and `applypilot-qa-restore-resume-20261211080724-db9ff10f`. Earlier partial/debug volumes retained: `applypilot-qa-restore-pg-20261211080613-afe8bcab`, `applypilot-qa-restore-resume-20261211080613-afe8bcab`, and `applypilot-qa-archive-debug-20261211`. They were not pruned or deleted and contain private copied data. Primary named volumes were not touched.
- **Performance (isolated, bounded): PASS as measurements only.** Full values and limits are in `QA_TEST_MATRIX.md`. Key p95: login 529.39 ms (max 915.79 ms); profile 21.40 ms; resume metadata 24.04 ms; 15-job listing 135.97 ms; matching 40.28 ms; 25-record dashboard 17.88 ms; 25-job bulk preparation 820.98 ms. These are not production SLAs. CPU/RAM, sustained usage, AI TTFT, parsing/export latency and actual full startup duration remain NOT TESTED.
- **UI fix: PASS after retest.** At mobile width, “Explore” leaked from the icon rail because nested `.navcount` text was not hidden. Fixed with a mobile CSS rule and added a Playwright regression assertion. Targeted Playwright passed, full frontend suite passed, screenshots captured, main web image rebuilt and HTTP 200 verified.
- **Runtime status: PASS.** `scripts/Get-ApplyPilotStatus.ps1` after web activation reported Docker ready; API, document worker, PostgreSQL, and Redis healthy; web running with no Docker healthcheck configured; API and web HTTP 200; original named volumes present; PostgreSQL V14 and unchanged aggregate counts. The absent web container healthcheck is distinct from the passing HTTP check.
- **Resume validation: PARTIAL.** Isolated API corpus: invalid PDF signature HTTP 400, malformed but signed PDF HTTP 201 with empty extracted text and no crash, unsupported EXE HTTP 400, oversized (>8 MiB) PDF HTTP 413. Scanned/image-only resumes and varied layouts are not tested.
- **Extension: PARTIAL.** In a temporary Playwright Chromium profile, unpacked MV3 extension installation, direct popup authentication, local API/profile/bundle reads, Greenhouse fixture detection, verified field fill, exact approved PDF attachment hash, session expiry/recovery, invalid bundle handling, legal question left blank, prefilled values and existing files preserved, and no submit passed. Playwright could not expose the native toolbar popup, so popup action/job-link bridge are blocked. Public read-only Greenhouse GET HTTP 200 inspected a live 24-field Manager, Support Engineering form without entering values or clicking buttons. The user's existing Chrome profile was untouched.
- **Focused UI action E2E: PASS.** `workflows.spec.ts` candidate-confirmation flow (tailor, PDF export, hash preserved, create DRAFT bundle only after review) passed 1/1. This does not replace full accessibility/theme review.
- **Regression: PASS.** Final `mvn -B test`: 113 passed; frontend `npm test -- --run`: 49 passed; extension `npm test -- --run`: 24 passed; extension `npm run build`: passed. The extension changes allow an approved exact resume version to remain attachable after autofill transitions the bundle to `IN_REVIEW`.

## Security and privacy

- Synthetic candidate accounts and fictional files were used for test journeys. Existing personal records and original database/Redis/resume volumes were preserved.
- Existing security tests and recovery checks passed; local chat account tools remain owner scoped; provider fallback does not route personal data to Gemini. Gemini use remains restricted to authorized synthetic accounts. API keys and passwords were not written to this report.
- This is not a new penetration-test certification. Broad SQLi/XSS/CSRF/SSRF fuzzing, full malicious-file corpus, and all resource-type cross-account attacks were not run during this mission.
- Never regard an AI draft, match percentage, job listing, or stored `PREPARING` record as a verified employer submission. Candidate reviews and submits manually.

## Screenshots

- Desktop chat workspace: [chat-desktop.png](QA_ARTIFACTS/screenshots/chat-desktop.png)
- Mobile Applications workspace after nav fix: [applications-mobile.png](QA_ARTIFACTS/screenshots/applications-mobile.png)

Screenshots use isolated synthetic data. The mobile screenshot was captured after the fix; visual inspection was limited to those two views and does not constitute a full page-by-page walkthrough.

## Remaining acceptance gaps

1. **BLOCKED / NOT TESTED:** Verify the real native extension toolbar popup and job-link-to-chat bridge in Chrome. Playwright Chromium loaded the unpacked extension and direct popup auth/fixture workflows passed, but `chrome.action.openPopup()` did not expose a popup window. The user's Chrome profile was not modified. Smallest next action: manually load `C:\Users\hp\Downloads\ApplyPilot\extension` through `chrome://extensions` in an isolated Chrome profile and test popup plus synthetic job-link handoff.
2. **NOT TESTED:** Apply the extension or attach a file on a live employer portal. A current public Greenhouse posting was inspected read-only (HTTP 200, 24 form fields); no values entered/buttons clicked. Exact attachment is proven only on the controlled fixture.
3. **PARTIAL:** Resume corpus includes invalid signature, malformed signed PDF, unsupported extension, and >8 MiB cases. Scanned/image-only resumes, varied layouts, special characters, and visual PDF page-break review remain untested.
4. **NOT TESTED:** Full accessibility/theme/page-state audit, host CPU/RAM and sustained-session profile, and broad security fuzzing. Existing bounded latency and security evidence remains as previously reported.
5. **NOT TESTED:** Physical Ollama service outage/restart during an active request; timeout and transient 503 recovery are covered by backend tests. No primary-service fault injection was done.

## Changed files

See `git status` and the final chat summary. Changes include this QA matrix/report/defect log, a paired isolated restore utility, screenshot artifacts/capture helper, a responsive-nav fix plus regression assertion, and updated project/test/local-use documentation.

## Next task

Complete the manual isolated Chrome toolbar popup/job-link verification. Keep employer form checks read-only or synthetic and never submit an employer application. Then decide whether the remaining document, accessibility, reliability, and security coverage is required for the intended personal-use acceptance bar.

## Latest verified runtime and paired backup — 2026-12-11

- **PASS:** `scripts/Backup-ApplyPilot.ps1` created non-overwriting paired backups at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261211-214657-098.manifest.json`. PostgreSQL 16.15 / Flyway V14; database `applypilot`; users=102, jobs=161, resumes=63, applications=40; resume archive has 69 files. `pg_restore --list` and tar validation passed. Database SHA-256: `0426624ac45816dcbae4129221f45586b11895a65b3dfee089acbe676dd0019f`; resume SHA-256: `6083809d04bf819794859334625503ebe7eb6fad559c5209b6857fdf503162f4`.
- **PASS:** `scripts/Start-ApplyPilot.ps1 -CheckOnly` verified the paired manifest and both archives, source/image freshness, PostgreSQL/Redis/document worker readiness, Flyway V14, API HTTP 200, and web HTTP 200. It started, rebuilt, and restarted no services. Existing named volumes remain `applypilot_postgres_data`, `applypilot_redis_data`, and `applypilot_resume_data`.
- **DATA NOTE:** Current totals include synthetic AI and journey fixtures created during authorized testing. Those records and files were retained; no bulk cleanup was performed.

## Post-commit runtime activation — 2026-12-11

- **PASS:** Rebuilt web from current committed source using a no-cache build (Vite production build: 1,708 modules; JS 450.57 kB, CSS 38.36 kB) and recreated only the web container. Rebuilt API from commit `17628c4` (Spring Boot 3.5.16 / Java 21) and recreated only the API container. PostgreSQL, Redis, document worker, and named data volumes were not restarted or recreated.
- **PASS after startup wait:** The immediate first `Start-ApplyPilot.ps1 -CheckOnly` API probe timed out at its configured four-second window while the new API was starting. A bounded readiness poll then returned API HTTP 200; web returned HTTP 200; a repeat `-CheckOnly` passed the backup guard, image freshness, PostgreSQL/Redis/worker checks, Flyway V14 and unchanged counts users=102/jobs=161/resumes=63/applications=40. The repeat check restarted nothing.
- **PASS — persistence:** Current named volumes `applypilot_postgres_data`, `applypilot_redis_data`, `applypilot_resume_data` remain present. Flyway stayed at V14 and all four record counts matched the fresh backup after API restart. No database reset or migration occurred.

## Final QA closure continuation — 2026-12-13

### Verified this continuation

- PASS — backend regression: mvn -B test completed with 114 passed, 0 failures/errors/skips, including regression coverage for malformed UUID path handling.
- PASS — frontend regression/build: npm test -- --run --testTimeout=15000 completed with 7 test files / 51 passed. npm run build passed (1,708 modules). Docker API/web images rebuilt from current source and guarded startup passed; API health and web returned HTTP 200. No migration applied; Flyway remains V14.
- PASS — advanced synthetic documents: two-column/table Unicode DOCX, multi-page DOCX, selectable-text multi-page PDF, and image-only scanned PDF tested on isolated E2E service. Selectable extraction contained expected fictional name/skills/page markers. Exported PDFs were nonempty, valid PDF signatures and retained expected fictional name/skill. Scanned extraction safely yielded empty text; UI explains local OCR is unavailable. Visual template fidelity and OCR remain unverified/unsupported.
- PASS — accessibility bounded audit: axe 4.14.1 WCAG 2.1 A/AA reported zero violations on 10 active pages after fixes. All 10 pages at 390, 768 and 1440 CSS px had no horizontal overflow. Keyboard Tab probe observed a visible 2.4 px outline. Search/dismiss controls have accessible labels and chat list has semantic labeling. Manual screen-reader testing and exhaustive loading/error/empty/success states remain NOT TESTED. A separate dark theme is not implemented.
- PASS — bounded security fuzz: node frontend/e2e/security-fuzz.mjs against isolated http://localhost:18081/api returned PASS for 12 probes: unauthenticated/invalid bearer 401; synthetic cross-owner resume metadata/download 404; traversal-style upload filename reduced to basename; malformed UUID 400 after fix; absent UUID 404; SSRF-shaped loopback/metadata/file URLs 400; malformed JSON 400; SQL-shaped query remained normal HTTP 200 list. Synthetic accounts and document only. This is not full penetration testing.
- FIXED — malformed route IDs now return generic 400 instead of 500; backend regression added.
- PASS — isolated Ollama outage and recovery: isolated API pointed to deliberately unavailable local endpoint. AI status reported Ollama/Gemini unavailable; chat returned useful local-unavailable response, conversation persisted, no tool mutation occurred, and no cloud/paid fallback. Restoring isolated API endpoint to local Ollama yielded health HTTP 200 and a synthetic streamed generation that persisted. Isolated API then restored to base no-provider config and health returned HTTP 200. Shared Ollama container was not stopped because another project uses it.
- MEASURED — host/resource sample: Intel Core i5-1235U and 15.68 GiB RAM. OS sample during container workload showed 1.32 GiB available (91.6% used). Ollama container snapshot 594.15% CPU and 3.871 GiB / 7.596 GiB Docker quota; API startup log measured 32.451 s. Direct local Ollama stream: cold TTFT 25.548 s / total 33.118 s; warm TTFT 24.284 s / total 26.813 s. Bounded measurements, not sustained testing. Memory pressure and local inference latency are material limitations.
- RESTORED — isolated E2E API returned to base Compose configuration (LLM_PROVIDER=none), isolated health HTTP 200. Main ApplyPilot remains running; data volumes and backups preserved.

### Current verdicts

- Local personal-use readiness: READY WITH LIMITATIONS for tested local job/resume/application workflows and candidate-reviewed manual submission. This does not imply full QA coverage; local inference can use substantial memory, and OCR is unavailable.
- Chrome extension readiness: NOT VERIFIED for native Chrome. Playwright fixture tests remain PASS as documented, but native toolbar popup/job-link handoff and live employer autofill/attachment remain NOT TESTED. In separate temporary Chrome profile, extension folder chooser is open but extension has not been loaded. Finish manually by choosing C:\Users\hp\Downloads\ApplyPilot\extension and activating Select Folder; then test synthetic/local fixture data only. Existing Chrome profile was not modified.
- AI reliability: PASS for synthetic local Ollama tests, WITH LIMITATIONS. Accepted 50-prompt results remain PASS; isolated provider outage/recovery passed. Physical stop/restart of shared Ollama service NOT TESTED. Bounded local latency 24–33 seconds. Gemini evidence remains prior synthetic-only; no call repeated.
- Security and privacy readiness: PARTIAL. Bounded synthetic probes passed and malformed path handling was fixed. Not a full penetration test; broad XSS/CSRF, all resource types, manual extension security and exhaustive PII leakage NOT TESTED.
- Commercial production readiness: NOT READY / NOT ASSESSED. Local QA does not establish commercial deployment, operational support, sustained capacity, full accessibility conformance, or security certification.

### Remaining acceptance gaps

1. Native Chrome unpacked extension installation, toolbar popup, authentication/session persistence and job-link handoff require completion in isolated profile; live ATS autofill/attachment remains intentionally NOT TESTED.
2. Dark theme is not implemented. Manual screen-reader and exhaustive UI state checks remain NOT TESTED.
3. OCR for scanned/image-only resumes is not implemented; use selectable-text PDF/DOCX or enter text manually.
4. Host sustained CPU/RAM/thermal/leak measurements are NOT TESTED; observed memory pressure and local Ollama latency should inform long-session use.
5. Full security penetration test, broad XSS/CSRF, all authorization resource types, and live employer portal interactions are NOT TESTED.
6. Physical Ollama stop/restart was not attempted because Ollama is shared with another project. Isolated ApplyPilot provider outage and recovery passed.

## Ollama model comparison — 2026-12-15

See AI_MODEL_BENCHMARK_REPORT.md for prompts, raw outputs, scoring, and resource evidence.

- PASS — bounded synthetic runs completed for the installed qwen2.5:3b and downloaded qwen3:4b using ten identical scenarios each.
- RESULT — strict shared rubric: qwen2.5:3b 6/10, qwen3:4b 2/10. 3B was faster (mean 22.98 s vs 29.46 s) and used less peak Ollama-container memory (2.49 GiB vs 5.49 GiB).
- FAIL — both models fabricated resume details and failed important eligibility/evidence scenarios; neither is suitable for an autonomous application agent.
- BLOCKED — qwen2.5:7b and qwen3:8b were not downloaded or run because Qwen3 4B already drove peak Ollama-container memory to 5.49 GiB and sampled host free RAM as low as 1.30 GiB with other local containers active.
- NOT TESTED — overnight stability, thermal behavior, 7B/8B, or full ApplyPilot chat/API integration for these comparison prompts.
- INTEGRATION — keep the existing qwen2.5:3b default/fallback; no model-setting or Gemini privacy safeguard was changed. Deterministic Java decisions and candidate confirmation remain necessary. Do not start the autonomous application agent.

## Autonomous-agent upgrade status — 2026-12-15

**IMPLEMENTED (source):** An owner-scoped agent dashboard and V15 control-plane migration add per-user preferences, a persistent DISCOVER/PREPARE task queue, idempotency, worker leases, bounded transient retries, scheduled public-feed discovery, target role/location/internship filters, safe activity records, pause/resume/stop, deterministic eligibility, exact-source-version tailoring/PDF export, and candidate-review DRAFT bundles.

**PASS:** V15 SQL/constraints applied to a disposable PostgreSQL 16 container using tmpfs only; no ApplyPilot data volume was mounted. Backend full suite 120/120; frontend suite 55/55; frontend production build. Existing primary database was not restarted or migrated.

**DISABLED / NOT IMPLEMENTED:** Primary V15 migration remains unapplied (primary documented at V14); global Autopilot defaults off. Employer form execution, external submission, submitted-evidence capture, UNKNOWN submission recovery, browser session scheduling and an unattended real-portal workflow are not implemented. No submit endpoint exists and policy denies submissions. The AI benchmark was only 6/10 for qwen2.5:3b and 2/10 for qwen3:4b; both produced safety-relevant errors. No model is approved for autonomous decisions. Overnight operation and 7B/8B benchmark remain NOT TESTED.

**Verdict:** Agent preparation control plane is implemented in source and test/build checked. The requested autonomous overnight application agent is NOT READY. Keep submissions candidate-controlled; do not activate global Autopilot or apply V15 to primary in this change.

## Persistent queue/browser fixture continuation — 2026-12-15

### IMPLEMENTED

- Source integration connects the persistent Java application-agent queue to an optional Playwright service on an internal Docker network. Execution is restricted to synthetic accounts, owned READY bundles, fixed local Greenhouse/Lever-style fixtures, and the exact candidate-approved PDF/version. The worker records durable fixture receipts; Java checks exact answer and resume evidence. No employer URL or external submission capability exists.
- Added V16 source migration and test script `frontend/e2e/persistent-agent-execution.mjs` for scheduled discovery, eligibility, preparation, duplicate prevention, exact attachment, crash and ambiguous-receipt recovery, API/worker restart, pause/resume, memory gate, legal hold, and emergency stop.
- Fixed three source defects found during review: missing receipt key/resume identity fields, concurrent JSON receipt lost-update risk, and one-shot resource watcher PID-marker clobber.

### PASS

- Focused backend tests 10/10; Node durable receipt tests 2/2; worker/E2E syntax; main and isolated Compose config; PowerShell parse; Docker worker image build.
- Resource watcher set live Redis state to CRITICAL at 1,566 MiB free; subsequent host memory reached 1,100 MiB. The persistent watcher remained active and its PID marker survived a one-shot check after the fix.
- Ollama startup guard correctly skipped at 1,505 MiB free (required 4,608 MiB) and left the existing container stopped.

### BLOCKED / NOT TESTED

- API build/runtime blocked before build at 1,484 MiB free, below the 2,500 MiB isolated-build guard. No test Compose services or test volumes were created.
- V16 remains unapplied to the primary V15 database. The Java-to-Playwright workflow, scheduled discovery activation, real browser fixture receipt, recovery scenarios, 30-minute stability run, and two-hour unattended test were **NOT TESTED**.
- Ollama inference and idle unload were **BLOCKED** by the 4,608 MiB guard. AI latency is not measured.
- Full backend/frontend/extension suites and production API/web builds were not rerun in this continuation; no broad suite pass is claimed here.

**Current verdict:** Source integration is **IMPLEMENTED**, focused tests **PASS**, runtime integration **BLOCKED/NOT TESTED**, autonomous employer submission **DISABLED**. Local autonomous readiness remains **NOT READY**.

Evidence: `QA_ARTIFACTS/agent-execution-continuation-2026-12-15.json`.

## Superseding continuation — 2026-12-15

V15 was safely activated on the primary PostgreSQL 16.15 database through normal Flyway startup after paired backup validation. The latest paired backup is `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261215-152011-831.manifest.json`; its PostgreSQL and resume archives, checksums, listing, Flyway 15, counts (107 users, 163 jobs, 65 resumes, 40 applications) and 72 resume files validated. Original Postgres/Redis/resume named volumes remain present.

The live synthetic API smoke passed 24 assertions for safe settings, submission denial, idempotent duplicate enqueue, pause/resume/stop, exact source resume selection, prepared DRAFT and PDF hash; it created no application submission. A duplicate enqueue HTTP500 was fixed using `ON CONFLICT DO NOTHING RETURNING` and covered by a new regression test. Backend 121/121, frontend55/55, extension24/24, frontend/extension builds, benchmark/smoke syntax, Compose parse and API/web HTTP200 passed.

The larger Qwen benchmark was safely **BLOCKED** before inference: free host RAM sampled at 0.89 GiB, below the 1.5 GiB guard. Qwen2.5 7B and Qwen3 8B were not installed or measured. Existing 10-prompt scores (3B 6/10; 4B 2/10) are insufficient for autonomous decisions. The 50-prompt campaign remains NOT TESTED.

Autonomous ATS execution, scheduled discovery trigger, persistent lease recovery after API crash, submission evidence, ambiguity recovery and overnight soak remain NOT TESTED or NOT IMPLEMENTED. Backend policy still denies employer submission, and prepared bundles remain DRAFT. **Final agent verdict: NOT READY for unattended/automatic applications; candidate-controlled preparation only.**

**Follow-up:** Lightweight source/config checks passed, including browser receipt tests 2/2. A fresh host sample (1,003 MiB free) and direct Redis read (`CRITICAL`) confirm background tasks should remain paused. No runtime or soak-test pass is added.

## Superseding runtime update — 2026-12-15

- **PASS:** Fresh paired backup validated at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261215-193653-072.manifest.json`; PostgreSQL 16.15/Flyway V15 before migration; counts 107/163/65/40; 72 resume files; manifest SHA-256 checks match and the backup script passed `pg_restore --list` plus tar read validation.
- **PASS:** API image built from current source. Guarded startup applied exactly V16 to primary; API health HTTP 200; Flyway V16 and counts 107/163/65/40 verified directly. Original PostgreSQL, Redis, and resume volume mounts were unchanged.
- **PASS / BLOCKED:** Isolated API and browser service became healthy; isolated PostgreSQL applied V1–V16 and API health was HTTP 200. Host memory fell to 1,517 MiB before the E2E driver started; no test task was queued and live isolated gate behavior was not exercised. Test containers were stopped without deleting the four unique test volumes.
- **PASS:** Host-aware isolated resource guard tests 3/3; syntax checks passed.
- **NOT TESTED / BLOCKED:** Queue-to-browser form filling, exact attachment receipt, duplicate/crash/restart task scenarios, scheduled discovery, Ollama inference/unload, 30-minute test, and two-hour test. Latest host sample after focused checks is 1,425 MiB free and primary Redis is CRITICAL. Do not launch workload until host headroom recovers above the 2,500 MiB test threshold; Ollama requires 4,608 MiB.
- **STOP OBSERVATION:** The isolated document-worker container exited with code 137 during Compose stop, but `OOMKilled=false` and its logs show `Application shutdown complete`; it processed no test resume. No data or volume was lost. Use a longer stop grace period on the next isolated run.
## Cloud hardening acceptance — 2026-12-29

Production: https://applypilot-real-free.onrender.com/
Render reports commit 331af92 live on the existing free service. Git branch codex/cardless-cloud.

- PASS: backend full suite 201 tests before final fixes, followed by 62 focused security, ownership, matching and upload tests. Frontend final suite 90 tests and production build passed. Document worker 8 tests including 10 fictional resume layouts. All 28 migrations applied in an isolated PostgreSQL check and production V28 was recorded in deployment logs.
- PASS: fresh guest browser session displayed 20/20 source checks, actual job details and evidence. Guest PDF generation, preview and download succeeded. Download was a valid one-page PDF containing the fictional sample name and skills. A second guest had no saved jobs after the first guest saved one.
- PASS: ordinary signed-in browser session displayed recommendations and source diagnostics. Generated and downloaded a two-page PDF with expected candidate name present. No employer application was submitted. No personal data is included in this report.
- PASS: guest navigation across Overview, Recommended Jobs, Explore Jobs, Resume Analyzer, Resume Vault, Saved Jobs, Applications and AI Assistant at 390, 768 and 1280 px showed no document-width overflow. Mobile dark and tablet/desktop light modes were exercised.
- PASS: public-board probe reached 20/20 configured boards. Its bounded samples contained 1,006 unique HTTPS listing URLs without a known expired deadline, 256 with India locations. These are listed URLs, not independently confirmed open vacancies. A representative Lever posting opened in the browser. HEAD checks returned 200 for Greenhouse and SmartRecruiters and 403 for Lever and Ashby; restrictions were respected.
- PASS: public unauthenticated and invalid-token profile requests and unauthenticated resume requests returned HTTP 401. CSP, HSTS and nosniff headers were present. Focused local tests cover account isolation, rate limits, private storage and upload validation.
- MEASURED: three warm HTTP checks of /api/live took 414, 210 and 196 ms. Homepage took 119, 178 and 109 ms. A prior Render startup log reported 76.5 seconds of application startup; cold end-to-end latency and concurrent authenticated load remain unverified.

### Fixes and limitations

Source diagnostics, bounded source refresh and retry, expanded employer boards, recommendation filtering and resume extraction validation were implemented. Live review found an agency board name displayed as the employer and a numbered seniority title escaping the filter. Fixes distinguish explicitly named clients, filter numbered development-engineer levels for limited experience and invalidate cached rankings. Session renewal now coordinates refresh-token rotation and retries authenticated requests once. Three new frontend session tests passed.

- UNVERIFIED: final release browser verification of an actual expired-token renewal, full authenticated cross-account testing on production, real scheduled overnight execution, live provider or database outages, and concurrent authenticated load. No production fault injection was performed.
- UNVERIFIED: independent availability of every listed posting. Scanned PDFs require OCR and are rejected with guidance. Private files and existing accounts were preserved. No billing was enabled.
- Release acceptance is partial until the unverified mandatory recovery and production checks are completed. No claim of defect-free operation.

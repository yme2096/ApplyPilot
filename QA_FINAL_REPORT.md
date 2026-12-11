# ApplyPilot Startup QA and Release Acceptance Report

Date: 2026-12-11
Scope: Existing local installation, isolated synthetic E2E/recovery/performance stacks, prior valid live API/AI evidence reused where code and configuration were unchanged. No real employer application was submitted, no paid billing was enabled, no personal Chrome profile was modified, and no primary database/Redis/resume volume was reset.

## Executive verdict

**Full QA release acceptance: NOT READY.** The current source and local stack support a substantial personal-use workflow, and the tested workflows passed. However, this mission's release criteria are not all satisfied: the requested 50 distinct AI prompt campaign was not executed; three complete candidate journeys with controlled simulated submissions and post-restart historical-file hash verification were not executed end to end; Chrome popup/live ATS verification remains manual and untested; comprehensive document-format, accessibility/theme, sustained resource, and performance sampling are incomplete. No failure or pass is fabricated for these gaps.

**Limited local personal-use workflows: operational within tested scope.** Local web/API and existing services were running; synthetic real-job discovery, resume customization/export, exact resume-version application preparation, Ollama/Gemini evidence from prior live runs, automated E2E, and failure recovery have passing evidence. Candidate must review all generated documents and application answers and submit manually on employer sites. This is not a claim of universal ATS compatibility or commercial production readiness.

## Test totals

Unique automated cases: **197** — **196 passed, 1 skipped, 0 failed**. One additional targeted Playwright re-execution after the mobile fix passed, for 198 total test executions. No blocked case is included in these test-run totals; mission-level acceptance gaps are separately marked NOT TESTED.

| Suite | Actual result |
|---|---|
| Backend `mvn -B test` (Java 21 / Spring Boot 3.5.16) | 106 passed, 0 failed, 0 errors, 0 skipped |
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
- **Application data persistence/history subset: PASS.** Exact resume ID/version and answer evidence snapshots were retained; historical version download matched recorded SHA-256. Reusing version 3 in a second company draft produced a separate answer snapshot. Multi-application historical retrieval after restart and synthetic submission confirmation were not run in this mission.
- **AI: PASS on prior executed tests.** Prior live Ollama synthetic evidence draft and tool execution, plus prior Gemini synthetic allowlisted streaming/function tool execution, are documented in `PHASE_TEST_REPORT.md`. No provider live call was repeated here. Gemini remains synthetic-only; no paid fallback or billing. This mission did not execute 50 prompts or induce a physical Ollama outage.
- **E2E user workflows: PASS.** Registration/profile/session refresh/logout; responsive app workflow; resume upload/correction/matching/bulk review/ownership; application tracking/follow-ups/preferences/notifications; Certification Vault private PDF checks. Conditional live Greenhouse E2E was skipped.
- **Recovery: PASS.** Seven isolated recovery cases: registration; Redis outage caused login to fail closed with HTTP 503; PostgreSQL outage gave readiness HTTP 503; worker outage preserved resume metadata and readiness reported 503; metadata survived API restart. E2E services were restored by the harness. No primary services were fault-injected.
- **Paired restore: PASS.** `scripts/Test-PairedBackupRestore.ps1` restored the existing verified dump and resume archive into newly created isolated QA volumes. Restored PostgreSQL 16.15 / Flyway 14 and counts users=71, jobs=126, resumes=33, applications=12. All 28 expected files had matching relative paths, sizes, and SHA-256; original resume volume reported unchanged. Manifest: `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261211-132037-874.manifest.json`.
- **Restore drill retention note.** Successful volumes retained: `applypilot-qa-restore-pg-20261211080724-db9ff10f` and `applypilot-qa-restore-resume-20261211080724-db9ff10f`. Earlier partial/debug volumes retained: `applypilot-qa-restore-pg-20261211080613-afe8bcab`, `applypilot-qa-restore-resume-20261211080613-afe8bcab`, and `applypilot-qa-archive-debug-20261211`. They were not pruned or deleted and contain private copied data. Primary named volumes were not touched.
- **Performance (isolated, bounded): PASS as measurements only.** Full values and limits are in `QA_TEST_MATRIX.md`. Key p95: login 529.39 ms (max 915.79 ms); profile 21.40 ms; resume metadata 24.04 ms; 15-job listing 135.97 ms; matching 40.28 ms; 25-record dashboard 17.88 ms; 25-job bulk preparation 820.98 ms. These are not production SLAs. CPU/RAM, sustained usage, AI TTFT, parsing/export latency and actual full startup duration remain NOT TESTED.
- **UI fix: PASS after retest.** At mobile width, “Explore” leaked from the icon rail because nested `.navcount` text was not hidden. Fixed with a mobile CSS rule and added a Playwright regression assertion. Targeted Playwright passed, full frontend suite passed, screenshots captured, main web image rebuilt and HTTP 200 verified.
- **Runtime status: PASS.** `scripts/Get-ApplyPilotStatus.ps1` after web activation reported Docker ready; API, document worker, PostgreSQL, and Redis healthy; web running with no Docker healthcheck configured; API and web HTTP 200; original named volumes present; PostgreSQL V14 and unchanged aggregate counts. The absent web container healthcheck is distinct from the passing HTTP check.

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

1. Run at least 50 distinct, meaningful Ollama chat prompts; assert each tool choice/result against actual database/API state and include ambiguity, injection, unsupported requests, repeated/long context and false-success cases.
2. Complete three distinct full synthetic candidate journeys including simulated candidate confirmation, exact-file hash history, reuse, app restart, and post-restart hash comparison. Current evidence covers a real synthetic live workflow and E2E subset, not all three journeys.
3. Manually verify unpacked extension popup, authentication expiry/recovery, supported controlled ATS fixtures/live forms and exact file attachment in an isolated Chrome profile. Existing Chrome profile was not changed.
4. Run representative PDF/DOCX corruption, scanned/layout, oversized and special-character corpus; visually inspect exported PDFs across page breaks.
5. Run accessibility automation/manual keyboard/contrast and all active page loading/empty/error-state checks; verify light/dark themes.
6. Record CPU/RAM and sustained-session measurements; startup, PDF generation, resume parsing and Ollama first-token/complete timings; bounded concurrent requests.
7. Complete broad security fuzz checks and verify any outstanding dependency advisories in the current exact source revision.

## Changed files

See `git status` and the final chat summary. Changes include this QA matrix/report/defect log, a paired isolated restore utility, screenshot artifacts/capture helper, a responsive-nav fix plus regression assertion, and updated project/test/local-use documentation.

## Next task

Run the 50-prompt local Ollama evaluation on synthetic-only data with state assertions; then complete the three historical-resume/restart journeys and isolated Chrome extension workflow. Keep all employer submission simulated and candidate controlled.

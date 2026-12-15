# ApplyPilot Local Development Guide

This guide is for the existing Windows/Compose development setup. ApplyPilot is not production-ready. The commands preserve the named PostgreSQL, Redis, and resume volumes; routine shutdown uses `stop`, never volume removal.

## QA update — 2026-12-11

The comprehensive local QA pass fixed the mobile collapsed-nav label and rebuilt only the web image. `http://localhost:5174/` returned HTTP 200. Backend 106, frontend 49, extension 24, worker 4, browser E2E 6 passed / 1 skipped, and isolated recovery 7 passed. The existing paired backup restored successfully into separate QA volumes and all 28 document hashes matched. See `QA_FINAL_REPORT.md` for exact test scope, performance and remaining NOT TESTED items. Full release acceptance is not complete.

Use `PERSONAL_USER_GUIDE.md` for the daily workflow and unpacked extension folder. The restore-test volumes contain private backup copies and are intentionally retained. Do not delete or prune them without a separate safe review.

## Prerequisites and first setup

- Windows 10/11, Docker Desktop with the Linux engine, PowerShell, Java 21, Maven 3.9+, Node.js 20+, and Git.
- Open Docker Desktop and wait for **Engine running**. The scripts detect an unavailable engine and stop without starting services.
- Keep the existing `.env`. If setting up a fresh checkout, copy `.env.example` to `.env`, then set unique local `POSTGRES_PASSWORD` and a random `JWT_SECRET` of at least 32 bytes. Never share `.env` or paste its contents into logs.
- The startup script refuses to run if any existing primary volume is missing. It also validates the latest database backup and refuses to start the API unless the database reports Flyway V11.

## Daily commands

Run these from the repository root in PowerShell 7 (`pwsh`):

```powershell
pwsh -NoProfile -File .\scripts\Start-ApplyPilot.ps1
pwsh -NoProfile -File .\scripts\Get-ApplyPilotStatus.ps1
pwsh -NoProfile -File .\scripts\Stop-ApplyPilot.ps1
```

Before startup, create a paired backup with `Backup-ApplyPilot.ps1` when the current database/files need a new recovery point. `Start-ApplyPilot.ps1` validates the newest paired manifest, archive checksums/listings, existing named volumes, Flyway V11, and database counts. It starts services with `docker compose up -d --no-build`; it never rebuilds, runs `down`, removes volumes, or applies migrations. It also refuses to start if the existing API or web image predates the latest source change. It waits for `/api/health` and the web root to return HTTP 200 when those checks are reachable.

The current local images are stale relative to source, so the guarded startup currently stops before starting any service. A current-source image must be supplied or the candidate must explicitly authorize a targeted API/web image build before local application use can resume. Existing PostgreSQL, Redis, and resume volumes are preserved.

Services and URLs:

| Service | Local address |
|---|---|
| Web | [http://localhost:5174](http://localhost:5174) |
| API readiness | [http://localhost:8081/api/health](http://localhost:8081/api/health) |
| PostgreSQL | `localhost:5434` |
| Redis | `localhost:6379` |
| Document worker | Internal Compose network, port 8000 |

For safe shutdown, `Stop-ApplyPilot.ps1` uses `docker compose stop`. It leaves containers and all named volumes in place. Never use `docker compose down -v`, `docker volume prune`, or `docker system prune` for routine work.

## Status and tests

The status script reports Docker Engine availability, Compose service state, API/web HTTP status, PostgreSQL/Redis/worker readiness, primary volume presence, Flyway version, and aggregate user/job/resume/application counts. It is read-only.

Run the suites and builds:

```powershell
mvn -B -f .\backend\pom.xml verify
Push-Location .\frontend; npm test; npm run build; Pop-Location
Push-Location .\extension; npm test; npm run build; Pop-Location
```

The isolated Playwright environment is separate from the primary Compose database. Run its preflight from the repo root with `pwsh -NoProfile -File .\frontend\e2e\start-isolated.ps1`, then from `frontend` run `npm run test:e2e`. Review `docker-compose.e2e.yml` and the preflight guard before running it; do not point tests at the primary stack. Existing automated suites do not verify live Chrome authentication/ATS behavior or real Ollama generation.

## Backups

Create a new timestamped PostgreSQL custom archive and a read-only archive of the existing resume volume:

```powershell
pwsh -NoProfile -File .\scripts\Backup-ApplyPilot.ps1
```

Files and a SHA-256 manifest are written under `%LOCALAPPDATA%\ApplyPilot\backups`. The script never overwrites an existing file, verifies the PostgreSQL archive with `pg_restore --list`, validates the resume tar archive, and hashes both. These backups contain candidate data; keep the folder private and encrypted according to your local policy. Run backups while the application is idle to reduce the chance of a file changing during the separate database/file snapshots.

## Isolated restore guide

Never restore into `applypilot_postgres_data`, `applypilot_resume_data`, the primary Compose project, or the existing `applypilot-restore-drill-data` volume. The documented earlier drill restored PostgreSQL into a separate volume but did not restore resume binaries. A current paired restore drill remains pending until Docker startup and a fresh paired backup succeed.

For a new restore drill, use a new timestamped volume name that does not already exist, create isolated PostgreSQL and resume containers with no published port or network access, validate the archive hashes first, restore PostgreSQL into the blank isolated database, and extract the resume archive into the blank isolated resume volume. Compare Flyway, aggregate row counts, resume-version references, file counts, and every file hash against the backup manifest. Do not use `--clean` against an existing volume. Retain or remove only the uniquely named drill volumes after confirming they contain no needed data; never prune Docker volumes globally. See `DATABASE.md` and `DEPLOYMENT.md` for the database-only drill evidence and limitations.

## Troubleshooting

- **Docker Engine unavailable:** Open Docker Desktop and wait until Engine is running; rerun the status script. The startup script does not launch Docker Desktop or reset containers.
- **Primary volume missing:** Stop. Do not let Compose create an empty replacement. Inspect Docker Desktop's volume list and recover from a verified backup only into a new isolated target.
- **Backup invalid or missing:** Startup stops before starting the API. Preserve the archive and inspect it; create a fresh backup from the running original database before any migration.
- **Database version is not V14:** Startup starts only the existing PostgreSQL/Redis/worker services and stops before API startup. Verify schema history and create a current verified backup before planning any migration.
- **API or web health timeout:** Run the status script. Inspect logs only after redacting email addresses, tokens, resume contents, answer text, and credentials. Do not include `.env` in diagnostic output.
- **Port conflict:** Check only the documented loopback ports. Do not change database ports or volume names without reviewing the Compose configuration and current clients.

## Optional integrations

Ollama `qwen2.5:3b` is installed locally and enabled for private answer drafting in the ignored `.env`; Gemini is enabled only for the exact synthetic test account. Sample configuration leaves AI off. Neither provider downloads models automatically, and no paid fallback is configured. A synthetic answer draft and Gemini streamed tool call were live-tested on 2026-12-09; real-candidate Gemini processing remains disabled by the exact test-domain gate. Chrome extension installation into the existing profile and live ATS behavior remain **NOT TESTED**; see `extension/README.md`.
# Certification Vault local setup

The Certification Vault source requires Flyway V12 before its API or UI can run against PostgreSQL. Before applying the migration, follow the existing backup procedure and run the normal API startup path; do not alter Flyway history or reset volumes. The PDF files use the existing private uploads volume. Uploads are limited to 10 MiB and `.pdf`; malware scanning reports `NOT_CONFIGURED` unless an operator wires a scanner implementation. Issuer/Credly URLs are candidate-provided and are not independently checked.

After V12 is activated, open **Certification Vault**, create one record per certification, enter the issuer/name and issue date, leave expiration blank only for a non-expiring credential, optionally add the credential ID, result, and HTTPS issuer/Credly links, and attach the matching PDF. Confirm each status badge and candidate review state. When using certifications in a resume export or application bundle, select only the relevant credentials and review/approve the captured metadata. ApplyPilot does not submit certificate files to employers automatically.

## Chat-first continuation (2026-12-03)

**Source status:** Chat is persistent and account-scoped, with deterministic read-only tools for profile, resume metadata, saved jobs, and application history. API routes are documented in the Chat conversations (V13) section. Existing workflow screens remain available. No AI model currently powers chat.

**Isolation result:** Current source and API were run in a dedicated Compose project with separate `applypilot-chat-validation-*` volumes and port 28081. V13 applied through normal Flyway startup; 13 migrations validated, current version 13. Synthetic owner CRUD/read and cross-account 404 checks passed. API health returned 200. An API restart did not remove conversation/message/tool records. The primary database and named volumes were not mounted.

**Limits:** This does not validate V13 against the primary database or represent a public deployment. The disposable stack was created for this verification and its synthetic data is not candidate data. Do not use `docker compose down -v` or remove its volumes as part of cleanup. Full deployment and model integration remain blocked/not tested as recorded in the test report.

## Current personal-use startup — 2026-12-09

The current local stack is verified and runs at `http://localhost:5174` (web) and `http://localhost:8081` (API). PostgreSQL uses `applypilot_postgres_data`, Redis uses `applypilot_redis_data`, and private resume files use `applypilot_resume_data`. The current database is PostgreSQL 16.15 / Flyway V14.

Daily commands from the repository root:

```powershell
./scripts/Start-ApplyPilot.ps1
./scripts/Get-ApplyPilotStatus.ps1
./scripts/Stop-ApplyPilot.ps1
```

Startup validates the newest paired backup and current database counts, then starts existing images with `--no-build`; normal API startup uses Flyway and applies only newer checked-in migrations. The current paired backup is `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-143943-536.manifest.json`. Rebuild only after source changes with `docker compose build api web`, then run guarded startup. Never use `docker compose down -v`, volume prune, or database reset.

Current aggregate counts (including synthetic smoke-test fixtures) are users=64, jobs=122, resumes=29, applications=8. A new paired backup at `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261209-155242-327.manifest.json` validates these counts at PostgreSQL 16.15/Flyway V14 and includes 21 resume-volume files. Synthetic fixtures remain; no real candidate data was changed or removed. The user confirmed the configured Gemini project is Free tier with paid billing off; the configured key passed synthetic model metadata, generation, streaming and tool-call checks. Gemini remains restricted to exact synthetic test-domain accounts because unpaid prompts may be used for product improvement. Local Ollama returned an evidence-cited synthetic draft. Extension resume attachment has been automated-tested in isolated Chromium; manual existing-Chrome and employer-portal checks remain **NOT TESTED**.

### Private conversational Ollama — 2026-12-09

Non-Gemini accounts now use the installed local `qwen2.5:3b` model when `/api/tags` confirms it is available. Run `./scripts/Start-ApplyPilot.ps1`, then open `http://localhost:5174`; chat indicates **Private local AI · Ollama** for those accounts. Candidate information stays on the machine. Gemini remains synthetic-only and is not a fallback for candidate data. No model download or paid service is required.

The startup guard was corrected to compare Docker's parsed UTC image timestamp without converting it through the Windows regional date format. Current live synthetic chat returned HTTP 200, streamed 26 deltas, persisted a response and executed an owner-scoped read tool. Full evidence is in [PHASE_TEST_REPORT.md](PHASE_TEST_REPORT.md). Manual Chrome and employer portal checks remain **NOT TESTED**.

## Resource-aware local operation — 2026-12-15

The API is capped at 1.25 CPU and 1 GiB RAM; the document worker is capped at 0.50 CPU and 512 MiB. These are ceilings, not targets. A hidden Windows watcher started by `Start-ApplyPilot.ps1` samples host free RAM every 10 seconds and publishes a short-lived status to ApplyPilot Redis. Below 1,792 MiB it marks the host `CRITICAL`; it returns to `NORMAL` only at or above 2,304 MiB. If the monitor or Redis status is missing, the background queue fails closed. The status script reports the gate and host memory. Safe shutdown stops only this watcher and the ApplyPilot Compose containers; it preserves every named volume.

Switch deterministic queue pacing without a service restart:

```powershell
./scripts/Set-ApplyPilotMode.ps1 -Mode DAYTIME
./scripts/Set-ApplyPilotMode.ps1 -Mode OVERNIGHT
```

Daytime permits at most one background task start per minute. Overnight uses a five-second minimum interval and enables scheduled discovery checks. Overnight discovery still requires the global `APP_AGENT_AUTOPILOT_ENABLED=true` setting plus the candidate's own Autopilot/discovery settings; defaults remain off. Automatic employer submission is rejected by backend policy in every mode.

Ollama requests now include `keep_alive: "5m"`, so a model is asked to unload five minutes after the request. This only takes effect when a request actually reaches Ollama. The existing shared Ollama container was idle (`/api/ps` reported no loaded models) and has been stopped to return its approximately 2.3 GiB idle container allocation; its `vetassist-ollama-models` volume and models were preserved. Start it on demand with `docker start vetassist-ollama-rc`; stop it again after `/api/ps` reports no loaded models. ApplyPilot remains configured for local `qwen2.5:3b`, and no cloud provider is used for private candidate information.

By user authorization, idle SupportIQ containers were also stopped with `docker stop` after the backend had no recent log lines and both databases reported zero active queries. Their volumes `supportiq_mvp_supportiq_pgdata` and `supportiq-phase1_supportiq_postgres_data` remain present. To resume them, start the two PostgreSQL containers first and then `supportiq_mvp-backend-1`; no data restore is needed.

### Measured local resource effect

Five-sample Docker windows before and after the ApplyPilot caps showed combined ApplyPilot container working set falling from about 562 MiB to 435 MiB (about 127 MiB / 22.6%). API average fell from 407 MiB to 288 MiB; document worker from 75 MiB to 64 MiB. API CPU samples stayed below 1%; the worker was normally below 0.4% with one short 33% sample. Host CPU sample averages were 15.9% before and 13.5% after; these short windows include unrelated desktop activity and are not a controlled performance benchmark.

Host free RAM did not show a sustained increase over the original baseline. It averaged 3,165 MiB before optimization, 2,432 MiB after stopping the idle other-project containers, and later fell to roughly 1,500–2,100 MiB while Maven/Playwright verification ran. The memory watcher set `CRITICAL` and paused queued background work. At last measurement it had not yet crossed its 2,304 MiB recovery threshold. Do not describe the laptop as resource-stable until `Get-ApplyPilotStatus.ps1` reports `NORMAL` after free RAM stays above the recovery threshold.

For performance/recovery scope, `frontend/e2e/local-browser-execution.mjs` is a **local controlled-fixture harness only**. It runs Greenhouse/Lever-style pages on loopback, with isolated Playwright profiles, synthetic answers, exact resume hash verification, local-only fixture receipts, duplicate keys, browser/worker crash injection, lease recovery, a background timer, legal-question hold, pause/resume and emergency stop. Its report is `QA_ARTIFACTS/local-browser-execution.json`. It does not connect to the Java API queue or an employer site and is not a production execution worker. Ollama was stopped during the run; only a localhost availability probe was made, not model inference.

After the three synthetic chat/browser checks, current PostgreSQL counts are users=67, jobs=122, resumes=29, applications=8, and conversations=11 at Flyway V14. Those three synthetic users/threads remain in the database for audit; all existing user records, resumes, and document volumes were preserved.

## Current personal workflow verification — 2026-12-11

The current local stack uses PostgreSQL 16.15 / Flyway V14 and the original named volumes. Authenticated synthetic workflow checks passed: profile read/update; live permitted public job search; fictional PDF upload and document-worker text extraction; saved-job match; tailored resume versioning and PDF export; READY preparation bundle; PREPARING application history with exact resume ID/version and answer-evidence snapshot; and download/hash verification of that exact historical PDF. A second distinct public posting reused the same exact resume version in a separate PREPARING application. No employer form was submitted.

Latest post-check counts are users=71, jobs=126, resumes=33, applications=12. These include synthetic test accounts, jobs, resumes and application records. A paired backup created after the checks is `%LOCALAPPDATA%\ApplyPilot\backups\applypilot-20261211-132037-874.manifest.json`; archive validation and SHA-256 checks passed. Keep the backup folder private.

### Chrome extension

The exact unpacked extension folder is `C:\Users\hp\Downloads\ApplyPilot\extension` (the folder containing `manifest.json`). To install manually, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select that folder. After rebuilding the extension, use its **Reload** button. Sign in through the popup with the local ApplyPilot account, prepare and approve a job-specific READY bundle in ApplyPilot, open a supported application form, review the mappings and exact resume version, then choose **Prepare fields for final review** or **Attach approved resume version**. Review all fields and submit manually on the employer site. Do not use a real employer portal as a test target.

Current automated extension tests/build pass, and prior isolated Chromium testing verified exact-version attachment and preservation of an already selected file. Installation in the existing Chrome profile, popup/session handling, and live employer ATS acceptance are still **NOT TESTED**; do not treat automated browser results as live Chrome compatibility.

### Current resource and service state — 2026-12-15

The latest `./scripts/Get-ApplyPilotStatus.ps1` run reports resource gate `NORMAL` at 2,102 MiB free RAM and runtime mode `DAYTIME`. Short samples varied from 2,606 to 2,066 MiB. They are below the 2,304 MiB recovery threshold but above the 1,792 MiB pause threshold, so the existing NORMAL state has not transitioned to CRITICAL. Treat overnight stability as **NOT TESTED** until free RAM remains at/above 2,304 MiB over a sustained observation.

Use these commands for ordinary local operation:

```powershell
./scripts/Start-ApplyPilot.ps1
./scripts/Get-ApplyPilotStatus.ps1
./scripts/Set-ApplyPilotMode.ps1 -Mode DAYTIME
./scripts/Stop-ApplyPilot.ps1
```

DAYTIME is the default safe pacing. Only select `OVERNIGHT` after checking host headroom; this does not turn on global or per-candidate Autopilot and cannot submit an employer application. The resource watcher pauses queued work under memory pressure and requires memory to recover to 2,304 MiB before resuming.

Ollama is intentionally stopped while unused to release about 2.3 GiB. Start the existing container on demand using `docker start vetassist-ollama-rc`, verify the local model is available, and stop it again when finished. `OLLAMA_KEEP_ALIVE=5m` asks Ollama to unload an idle model after requests; it does not stop the container. Live generation/unload after this configuration update is **NOT TESTED**. Its existing `vetassist-ollama-models` volume is preserved.

By your authorization, the idle SupportIQ backend and PostgreSQL containers are stopped. Their data volumes remain present. To resume that project, start its PostgreSQL containers first (`supportiq_mvp-postgres-1`, then `supportiq-postgres`) and then `supportiq_mvp-backend-1`; do not remove or recreate the volumes.

Current measurement summary: ApplyPilot container working set fell from 562 MiB to 435 MiB on average (22.6%). Host free RAM averaged 3,165 MiB before optimization; the earlier short sample ended at 2,102 MiB, below recovery but above the critical pause threshold. Full samples and limitations are in `QA_ARTIFACTS/resource-optimization-2026-12-15.json`. Resource reduction is measurable, but sustained host stability has not been established.

### Persistent fixture execution and current resource gate — 2026-12-15

The Java queue now has source support for an optional Playwright executor against **local fixtures only**. The isolated test definition is `docker-compose.e2e.yml` plus `docker-compose.agent-fixture.e2e.yml`; it requires a unique `AP_AGENT_TEST_ID`, an in-memory worker token, and newly isolated volume names. The test driver `frontend/e2e/persistent-agent-execution.mjs` authenticates a synthetic account, creates a synthetic resume/job/preparation, then verifies queue and fixture behavior. It uses fixed fixture types and cannot target or submit to a real employer. Do not start the optional fixture service in the primary project before the isolated migration/workflow has passed.

Primary V16 was applied through normal guarded startup after validating paired backup `applypilot-20261215-193653-072.manifest.json`; API health returned HTTP 200 and counts stayed users=107/jobs=163/resumes=65/applications=40. An isolated API also migrated its unique test database to V16 and returned HTTP 200. Queue work did not run: host memory fell to 1,517 MiB, Redis reported CRITICAL, and only the isolated test containers were stopped. Their four uniquely named volumes remain. Latest follow-up free RAM is 1,425 MiB and Redis reports CRITICAL; Ollama inference/unloading and stability tests remain blocked/unrun below their 4,608 MiB floor.

Once host memory is restored, first run the isolated integration only. Do not proceed to the 30-minute test unless the complete queue-to-fixture workflow passes; do not run the two-hour test unless the 30-minute run passes. Keep the worker internal-only, preserve all primary volumes, and leave real employer submission disabled. Current detailed results are in `QA_ARTIFACTS/agent-execution-continuation-2026-12-15.json`.

## Runtime preflight continuation — 2026-12-15

- **MEASURED / BLOCKED:** Two host samples were 1,391 MiB and 1,383 MiB free; a direct Redis read returned `CRITICAL`. This remains below the 2,500 MiB isolated build threshold and 4,608 MiB Ollama startup floor.
- **PASS:** Docker inspection showed the only running containers are ApplyPilot API, web, PostgreSQL, Redis, and document worker. The previously authorized SupportIQ services and Ollama container are already stopped; their volumes remain present. No additional unrelated service was stopped, and no ApplyPilot service was interrupted.
- **PASS:** Fresh paired backup validation, API image build, primary and isolated V16 migrations, and primary/isolated API health checks completed. Candidate row counts and original volume mounts were preserved.
- **BLOCKED / NOT TESTED:** Integrated queue tasks, form filling/attachment receipts, crash and duplicate recovery, Ollama inference/unload, and 30-minute/two-hour stability did not run because host RAM fell to 1,517 MiB and the gate was CRITICAL; a later lightweight follow-up measured 1,425 MiB free and Redis CRITICAL.
- **STOP OBSERVATION:** The isolated document-worker container exited with code 137 during Compose stop, but `OOMKilled=false` and its logs show `Application shutdown complete`; it processed no test resume. No data or volume was lost. Use a longer stop grace period on the next isolated run.

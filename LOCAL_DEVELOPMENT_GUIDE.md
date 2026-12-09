# ApplyPilot Local Development Guide

This guide is for the existing Windows/Compose development setup. ApplyPilot is not production-ready. The commands preserve the named PostgreSQL, Redis, and resume volumes; routine shutdown uses `stop`, never volume removal.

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
- **Database version is not V11:** Startup starts only the existing PostgreSQL/Redis/worker services and stops before API startup. Verify schema history and create a current verified backup before planning any migration.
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

After the three synthetic chat/browser checks, current PostgreSQL counts are users=67, jobs=122, resumes=29, applications=8, and conversations=11 at Flyway V14. Those three synthetic users/threads remain in the database for audit; all existing user records, resumes, and document volumes were preserved.

# ApplyPilot AI

An AI-assisted, resume-based job discovery and recommendation platform. Upload a
PDF or DOCX, review extracted evidence, and discover ranked opportunities from
public employer boards. Match scores explain evidence coverage; eligibility is
assessed separately and uncertain requirements require review.

**[Open ApplyPilot](https://applypilot-real-free.onrender.com/)** · Choose
**Try Live Demo** for an isolated fictional workspace, or sign in to your account.

The workspace includes Overview, Recommended Jobs, Explore Jobs, Resume Analyzer,
Resume Vault, Saved Jobs, Applications, AI Assistant and Settings. Review a posting,
customize an existing resume, preview and download its PDF, save the job and track
the application. Original files and prior versions are preserved. You control
submission to the employer.

## How recommendations work

- Resume extraction suggests skills and sections for review. Only explicitly
  verified profile skills count as verified evidence.
- Public Greenhouse, Lever, SmartRecruiters and Arbeitnow sources are configured
  in `application-realcloud.yml`. Ashby board import is supported for boards
  where access and use are permitted. Availability and coverage vary by source.
- Ranking separates required skills, preferred skills, role, location, education
  and recorded experience from mandatory eligibility. Missing evidence stays
  uncertain. Published compensation is displayed only when supplied by the source.
- A durable owner-scoped queue refreshes after resume changes and on the existing
  nightly scheduler. Manual refresh is paced. Guests have isolated, expiring
  sessions and do not run scheduled tasks. Source outages retain the last result
  and surface a refresh error.
- Core matching and resume tailoring work without an AI provider. Private
  candidate documents stay in trusted application processing. Public AI assistance
  is limited to sanitized inputs; no employer submissions are automated.

## Development

The backend requires Java 21 and Maven, the frontend Node.js, and the document
worker Python. See [LOCAL_DEVELOPMENT_GUIDE.md](LOCAL_DEVELOPMENT_GUIDE.md) for
guarded local startup and [deploy/cardless/README.md](deploy/cardless/README.md)
for the existing free-tier deployment and scheduler. The additive Flyway
migration V27 stores owner-scoped recommendation snapshots. No paid service is
required. Free-tier availability and quotas can limit scheduled processing.

## Historical implementation notes

The sections below describe earlier development milestones and may refer to
superseded navigation or deployment states.

## Cloud-first personal deployment

The [cardless pilot](deploy/cardless/README.md) uses Neon Free for scheduled public discovery and encrypted document storage. A Render Free web service is configured for the application, pending workspace access. The Oracle deployment path is retired because registration requires a payment card. Personal data remains local. Real employer submission remains disabled.

Phase 2 supports permitted Greenhouse/Lever sources, RSS/Atom feeds, public structured job metadata, source-linked company metadata retrieval, explainable criteria matching, and evidence-cited answer drafts through optional local Ollama. Public page import validates hosts and redirects, limits response size, and falls back to manual entry when metadata is unavailable. Company facts are only shown when present in page metadata; eligibility remains `UNKNOWN` when candidate/profile facts do not establish the requirement. A synthetic resume-based answer was generated and verified through local Ollama `qwen2.5:3b` on 2026-11-06; AI remains disabled by default and no model was downloaded during that test.

## Local development

Prerequisites: Windows PowerShell 7, Docker Desktop with the Linux engine, Java 21, Maven 3.9+, and Node.js 20+. Keep the existing `.env`; for a new checkout, copy `.env.example` and set local secrets. Use the guarded scripts and full setup instructions in [LOCAL_DEVELOPMENT_GUIDE.md](LOCAL_DEVELOPMENT_GUIDE.md):

```powershell
pwsh -NoProfile -File .\scripts\Start-ApplyPilot.ps1
pwsh -NoProfile -File .\scripts\Get-ApplyPilotStatus.ps1
pwsh -NoProfile -File .\scripts\Stop-ApplyPilot.ps1
```

The web UI is served on port 5174 and the API on port 8081; PostgreSQL uses host port 5434 (set `APPLYPILOT_POSTGRES_PORT` if a different free local port is required). Published Compose ports bind only to `127.0.0.1`. The startup script validates existing named volumes and the verified database/resume backup before starting services, then checks Flyway and record counts. Routine shutdown retains all volumes. This Compose stack is for local development, not production.

The backend uses Flyway migrations and does not rely on Hibernate schema update. The web app calls the backend API. See [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE.md](DATABASE.md), [API_DOCUMENTATION.md](API_DOCUMENTATION.md), [SECURITY.md](SECURITY.md), and [DEPLOYMENT.md](DEPLOYMENT.md).

Production deployment is not live. A separately reviewed Compose profile and release-image workflow are available as preparation; see [DEPLOYMENT.md](DEPLOYMENT.md). Do not use the local development stack for internet-facing hosting.

## Optional local AI

Ollama is the first supported AI provider. It is disabled by default, uses no API key, makes no paid calls, and never downloads a model automatically. See [AI_SETUP.md](AI_SETUP.md) for local installation, model selection, environment settings, and verification steps.

The chat workspace also contains an optional Gemini Flash-Lite streaming adapter for synthetic-account testing only. It is disabled by default and requires an explicit synthetic email allowlist plus a key. The free tier may use prompts and responses to improve Google products, so real candidate data is blocked from this provider. Do not enable paid billing. Configure `GEMINI_ENABLED`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `GEMINI_SYNTHETIC_EMAIL_ALLOWLIST` only for synthetic tests. Live inference is NOT TESTED until a key is provided. The provider does not replace local Ollama for evidence-bearing candidate answers.

## Chrome extension

Application Bundles support selecting multiple saved jobs, choosing an exact resume version per job, creating separate DRAFT preparations, and reviewing/correcting each answer in a consolidated screen before individually approving bundles as READY. Bulk state is persisted so review can continue after reload; employer forms are still prepared one at a time. The Manifest V3 extension can prepare supported fields from a READY bundle and attempts candidate-approved attachment of its exact resume version. It preserves existing form entries and never submits an employer form. Chrome installation and live ATS/file-input behavior remain NOT TESTED. See [extension/README.md](extension/README.md) for setup, automated coverage, safety checks, and browser-test limits.

## Current delivery status

The active product is moving to a chat-first workflow. Persistent conversations, authenticated/owner-scoped account reads, SSE streaming, optional synthetic-only Gemini function calling, private resume/certificate uploads, exact resume-version retrieval, application snapshot cards, explainable job matching, evidence-selected editable local-Ollama answer drafts, click-to-confirm public job import, DRAFT bundle preparation, exact-source resume tailoring/export, confirmed profile updates, application tracking creation from READY bundles, and candidate-confirmed APPLIED status are implemented in source. Application history also supports local exact-version comparison/reuse, follow-up scheduling/completion, notification read actions, and review-confirmed tracking status changes. Chat now includes an attributed public keyword search whose query is filtered locally against a fixed public feed, plus a private profile setup form; results remain unsaved until the existing confirmed import action. The chat UI and endpoint tests pass, while Gemini and Ollama live inference remain NOT TESTED. Parser-led onboarding for skills/experience, richer history filters, and full extension application-state handoff remain in progress. The extension has a local chat navigation link but no token transfer; live Chrome testing remains NOT TESTED. Active interview-preparation UI and question-generation endpoints are retired; application status `INTERVIEW` and historical records remain. Phase 3 remains in progress; Chrome popup/auth, live ATS and actual attachment checks remain NOT TESTED. Phase 5 is IN PROGRESS: isolated security/recovery/performance checks and local dependency scans have passed per the current report; two documented Spring MVC Trivy findings remain, and CI/production topology is prepared but not hosted or deployed. V14 PostgreSQL activation and public deployment are NOT TESTED. See [LAUNCH_PROGRESS.md](LAUNCH_PROGRESS.md), [PHASE_TEST_REPORT.md](PHASE_TEST_REPORT.md), [SECURITY.md](SECURITY.md), [DEPLOYMENT.md](DEPLOYMENT.md), and [PHASE5_READINESS_AUDIT.md](PHASE5_READINESS_AUDIT.md). ApplyPilot is not production-ready.

The latest Maven dependency audit uses Trivy over the 122-component runtime/test SBOM and records two narrowly scoped Spring exceptions. Frontend/extension npm audit and the worker pip-audit report zero findings after the Python dependency update. The 2026-11-06 browser/API, recovery, and local Ollama checks used synthetic data in isolated test services; they do not represent a production deployment. Phase 3 live Chrome checks remain NOT TESTED. The optional Gemini adapter is implemented but not configured/live-tested; its strict allowlist currently admits only synthetic test-domain accounts. Do not send real candidate information to Gemini's free tier: Google's terms state prompts and responses may be used to improve products. No paid billing or production AI provider is enabled.

## Isolated Phase 5 verification

Playwright end-to-end, performance, and recovery scripts target only the disposable `applypilot-e2e` Compose stack with separate `applypilot-e2e-*` volumes and synthetic accounts. From PowerShell, run `frontend/e2e/start-isolated.ps1`; it validates the database target and volume attachments, then starts and rechecks the isolated services. From `frontend`, run `npm run test:e2e`, `npm run test:perf`, or `npm run test:recovery`. The backup restore drill uses a separate `applypilot-restore-drill-data` volume. Never point these scripts at the primary Compose file or use `down -v`.

## Current local AI status — 2026-12-09

Live synthetic Gemini generation, chat streaming and the owner-scoped `list_saved_jobs` function call passed with the configured key. The owner confirmed the Google project is Free tier with paid billing disabled. Gemini remains gated to one exact `.test` account; real candidate data and resume contents are blocked. Local Ollama `qwen2.5:3b` produced an evidence-cited synthetic answer draft through the API. See [AI_SETUP.md](AI_SETUP.md) and the latest [test evidence](PHASE_TEST_REPORT.md). No paid fallback is configured. Manual Chrome profile/ATS verification remains **NOT TESTED**; ApplyPilot is not certified production-ready.
# Certification Vault

ApplyPilot's Certification Vault extends the existing certification records with expiry tracking, candidate-provided issuer/Credly links, private PDF attachments, and configurable in-app reminders. The API, ownership checks, valid/invalid PDF handling, integrity-checked download, duplicate prevention, and UI were verified against an isolated PostgreSQL database at Flyway V12. The primary database still requires the additive Flyway V12 migration before runtime use. Certificate links are not independently verified and the default malware scanner is not configured. See the [API documentation](API_DOCUMENTATION.md) and [database notes](DATABASE.md).

## Current chat-first increment

After a chat resume upload, ApplyPilot displays parsed structured data and editable extracted text for candidate review. Use **Save reviewed version** to create a separate resume version; this does not overwrite the original or update profile facts. If parsing has not completed, use **Refresh parsed evidence** later. The chat application-history card now supports filtering the displayed recent records by company/role and status.

### Hosted CI — latest chat-first increment

Commit `4222e6283ef6a79e6e299e78a1d9534958c590a7` passed GitHub Actions backend/frontend/extension/worker/security/E2E/performance/recovery checks. The production image job was skipped because no release tag was published. No production app was deployed. Live Gemini requires a key and free-tier requests can be used to improve Google products; ApplyPilot therefore only allows synthetic test accounts and blocks candidate personal data. See Google's [current Gemini API pricing and data-use table](https://ai.google.dev/gemini-api/docs/pricing).

## Local personal-use status — 2026-12-09

The stale local images have been rebuilt from current source with user authorization. Run `./scripts/Start-ApplyPilot.ps1` and open `http://localhost:5174`; the API is at `http://localhost:8081`. Current local Flyway version is V14. The API, web, PostgreSQL, Redis, and document worker passed local readiness checks. See [LAUNCH_PROGRESS.md](LAUNCH_PROGRESS.md) for current results and backup details. Live public job discovery and isolated Chromium exact-resume attachment were verified with synthetic test accounts. Gemini remains configured but disabled pending verification that the key's project cannot incur charges; manual Chrome-profile and live employer ATS checks remain **NOT TESTED**. This is local software readiness, not a production deployment or readiness claim.

### Local conversational AI update — 2026-12-09

Non-allowlisted accounts now use local Ollama when the configured model is installed. Live synthetic chat with `qwen2.5:3b` returned HTTP 200, streamed 26 deltas, persisted the reply, and executed an owner-scoped read tool. Gemini remains restricted to the synthetic allowlist; no paid fallback is configured. Start locally with `./scripts/Start-ApplyPilot.ps1` and open `http://localhost:5174`. Manual Chrome and live ATS verification remain **NOT TESTED**. This is not a production-readiness claim.

### Application-agent control plane

The new **Application automation** page provides manual discovery and preparation, target preferences, a durable queue, task history and safe stop controls. The backend migration is V15; source adds authenticated `/api/agent/**` settings, task, control and activity routes. A prepared opportunity is saved as a candidate-review DRAFT bundle and never marked ready/applied by the agent. Employer submission is absent and denied. The global background gate defaults off; the primary database is still V14 and V15 has only been checked in disposable PostgreSQL. Do not use this as an unattended submitter. See `API_DOCUMENTATION.md`, `DATABASE.md`, and `QA_FINAL_REPORT.md` for limitations.

### Public recruiter demo

Open [ApplyPilot](https://applypilot-real-free.onrender.com/) and select **Try Live Demo**. No credentials are required. Each session uses a fictional candidate and expires after 60 minutes. Search public opportunities, inspect matches, tailor the sample resume and export a PDF. Demo actions never submit to employers or enable scheduled Autopilot.

Guest capacity and public AI calls are bounded. Public AI receives only predefined, non-personal prompts, with local fallback when unavailable. New permanent accounts currently require an invitation. Public job availability depends on source availability.

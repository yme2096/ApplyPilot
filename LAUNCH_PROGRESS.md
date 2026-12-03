# ApplyPilot launch progress

## Current milestone — chat-first product foundation

**Repository:** `C:\Users\hp\Downloads\ApplyPilot`
**Date:** 2026-12-03
**Branch baseline:** `main` at `0af1bad`; this milestone is currently uncommitted.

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

### Scope and blockers

- Chat has no AI inference, streaming, uploads, onboarding, or write/mutation tools yet. Existing screens remain the fallback for discovery, resume editing, preparation and tracking.
- Gemini is not integrated/configured. Do not send candidate personal information to the free/unpaid tier under current Google terms; privacy and provider safeguards must be settled before candidate-data model calls. No paid service or key used.
- Public deployment, primary V13 activation, and Chrome popup/ATS/attachment checks remain NOT TESTED.
- Existing dependency exceptions and production readiness blockers remain; ApplyPilot is not production-ready.

### Exact next task

Define an acceptable data-handling/provider arrangement for candidate information, then implement the guarded model/provider and read-only structured tool orchestration with explicit confirmation gates for write actions. Continue isolated end-to-end validation before primary migration or deployment.

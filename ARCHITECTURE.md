# Architecture

ApplyPilot is a modular monolith: React/TypeScript web client, Java 21 Spring Boot REST API, PostgreSQL/Flyway persistence, Redis for queues/cache, and a Python worker for document processing. A Chrome MV3 extension communicates with the API only after explicit candidate login.

Implemented domain areas include identity, candidate profile, resume intelligence, job discovery/matching, evidence-backed candidate answer library, application bundles, and Phase 4 tracking/intelligence. V10/V11 are applied to the primary schema and add immutable resume/answer snapshots, follow-ups, interview preparation/scheduling, skill-gap progress, local notification rows, and notification preferences. V12 extends the existing certification table; it was validated through current API startup in the isolated E2E PostgreSQL database but remains unapplied to the primary schema. The optional Ollama provider has now generated a synthetic resume-grounded answer with exact evidence provenance in the isolated test environment; normal application configuration remains disabled by default. Local development uses PostgreSQL, Redis, and private local file storage.

The candidate remains responsible for final application submission. The extension prepares only supported form fields, preserves existing entries, and flags uncertain mappings. It uses browser-session token storage and fetches profile data on demand. Its high-confidence marker describes label matching, not independent verification of candidate claims. Legal/work-authorization answers require explicit popup confirmation. Resume attachment retrieves only the selected READY bundle's exact owner-scoped version and attempts to set one unfilled, unambiguous PDF/DOCX upload field after candidate approval. Automated DOM tests cover acceptance simulation and controlled failures; real Chrome and portal acceptance remain NOT TESTED. Bulk preparation uses an owner-scoped atomic API to create distinct job drafts with selected versions and a persisted batch ID. Candidates edit answers and notes in a consolidated review and approve each bundle separately before it becomes READY. The extension still autofills one active employer form at a time and never submits a form or bypasses CAPTCHA/security controls.

The API applies configurable Redis fixed-window request limits to authentication, ingestion, and AI-draft endpoints. Keys hash the direct socket peer address; forwarding headers are ignored. Redis failures fail closed with bounded timeouts. The Nginx web layer adds CSP/security headers, and Compose binds published ports to loopback and requires a database password. These are local-development protections, not a production deployment. Web access/refresh tokens use tab-scoped `sessionStorage`; this reduces persistence after the tab closes but does not prevent same-tab script access. Logout revokes the refresh token, while access JWTs can remain valid until their short expiry. `/api/health` checks PostgreSQL, Redis, and the document worker with a bounded deadline. A Trivy Maven SBOM scan is now implemented in CI and reports two documented transitive Spring findings; the full JSON report remains unfiltered. PostgreSQL-only isolated restore has passed; full resume-volume restoration, production monitoring, deployment, and penetration testing are not complete.

```mermaid
flowchart LR
  Web[React + Vite] -->|REST/JWT| API[Spring Boot modular monolith]
  Ext[Chrome MV3 extension] -->|REST/JWT| API
  API --> DB[(PostgreSQL)]
  API --> Answers[Owned answer library with evidence references]
  API --> Cache[(Redis)]
  API --> Store[Local/S3 document storage]
  API --> Worker[Python document processing worker]
  API -. optional local chat .-> AI[Ollama at localhost:11434]
```

All persistent schema changes are versioned in Flyway. Hibernate schema generation is disabled outside tests.

## Phase 4 and readiness

The Applications workspace now isolates API failures by section, presents accessible loading/error states, explicitly saves editable interview drafts, and exposes cited evidence. Automated component tests and authenticated Playwright journeys cover the core workflow; screen-reader and physical-device evaluation remain unverified. A live evidence-grounded generation was verified with local Ollama in the isolated E2E database on 2026-11-06. Phase 4 remains in progress pending the remaining visual/accessibility review.

Web access/refresh tokens are held in tab-scoped `sessionStorage`; the extension flow remains independent. Password-reset tokens travel in the URL fragment and are removed after successful use. Redis-backed rate limiting covers authentication, imports, and AI drafts; it fails closed with bounded Redis connection/command timeouts. `/api/health` checks PostgreSQL, Redis, and the document worker concurrently and has a bounded deadline. Resume parsing preserves uploaded metadata if the worker is unavailable and uses configured connect/request timeouts. E2E and recovery testing use isolated Compose databases and volumes; they never target the primary database. Certification Vault V12 has been validated in the isolated database; the primary schema remains V11. Phase 5 remains in progress; no production deployment is configured or approved.
# Certification Vault (V12; source implemented, primary migration pending)

The vault extends the existing `certifications` table and uses the existing authenticated profile identity. Metadata and private PDF bytes are owner-scoped; PDFs are stored beneath the existing private `app.upload-dir` on the document volume and never exposed as public URLs. Uploads are size- and signature/EOF-checked, hashed, and passed to a scanner interface. The shipped scanner reports `NOT_CONFIGURED` until an operator supplies an implementation. Archive is soft and retains the file.

Resume export and application bundles accept selected certification IDs, copy exact metadata and evidence references into their snapshots, and gate readiness on candidate approval. The PDF is not included in an employer submission. A scheduled job synchronizes configurable, deduplicated in-app expiry reminders with global user preferences. The primary database migration is V12 and remains unapplied pending the normal safeguarded activation.
# Chat-first milestone (V13)

The signed-in UI now opens a persistent conversation workspace. `ConversationController` authenticates every route, applies owner-scoped SQL predicates, and exposes a small deterministic read-only tool registry for the candidate's own profile, resumes, saved jobs, and applications. Tool results and assistant/user messages are persisted in the new V13 tables. No model can issue SQL, shell commands, filesystem access, or arbitrary HTTP requests. Existing manual product routes remain available as fallback.

The conversational workspace is currently an account-data reader, not the mission's complete AI agent: Gemini, model tool calling, SSE streaming, attachments, multi-step mutations, onboarding, and the complete application workflow through chat are NOT IMPLEMENTED. Active interview preparation has been removed from navigation and generation APIs; historical data and the `INTERVIEW` application-tracking status are preserved. Primary-database V13 activation has not been tested by this isolated stack.

# Optional local AI with Ollama

## Gemini status and candidate-data privacy

Gemini chat is currently enabled in the local `.env` for one exact synthetic test account only. The owner confirmed in Google AI Studio that the configured project is Free tier and paid billing is off. The configured key successfully listed model metadata and completed synthetic generation; Google does not return a billing-tier assertion through the model API, so the tier confirmation itself is from the owner's AI Studio check. Do not send resumes, profiles, application history, or personal/confidential data to Gemini. Google's [Gemini API terms](https://ai.google.dev/gemini-api/docs/terms) and [pricing/data-use page](https://ai.google.dev/gemini-api/docs/pricing) state that unpaid prompts/responses may be used to improve Google products and may be reviewed by people. The code rejects real-domain accounts even if mistakenly added to the allowlist, and rejects direct identifiers in request text/tool data.

ApplyPilot keeps local Ollama and Gemini behind separate provider paths. Standard/sample configuration leaves AI disabled. This local installation has `LLM_PROVIDER=ollama` for private evidence drafts and guarded Gemini enabled only for synthetic testing. No paid API, billing change, or automatic model download is used.

## Install and select a local model

1. Install Ollama for Windows from the [official download page](https://ollama.com/download/windows), or run its official PowerShell installer command: `irm https://ollama.com/install.ps1 | iex`.
2. In a new PowerShell window, install the requested model yourself: `ollama pull qwen2.5:3b`. This downloads about 1.9 GB. ApplyPilot never runs Ollama's model-pull API or downloads a model.
3. Confirm installation with `ollama list` and confirm the local API responds with `(Invoke-RestMethod http://localhost:11434/api/tags).models | Select-Object name`.

These installation and model-download commands are documented for you to run; they were not run on this computer.

Ollama's local chat endpoint is `POST /api/chat`; its response contains the assistant message content. ApplyPilot requests JSON output through this local API. See the [official chat API documentation](https://docs.ollama.com/api/chat).

## Configure ApplyPilot

Set these variables in `.env`:

```dotenv
LLM_PROVIDER=ollama
OLLAMA_MODEL=qwen2.5:3b
LLM_TIMEOUT_MS=30000
```

For an API started directly on Windows, set:

```dotenv
OLLAMA_BASE_URL=http://localhost:11434
```

For a Docker Compose API container, use Docker Desktop's host gateway:

```dotenv
OLLAMA_BASE_URL=http://host.docker.internal:11434
```

The backend accepts only local Ollama addresses (`localhost`, loopback, or `host.docker.internal`). Remote model endpoints are rejected so this adapter cannot make paid cloud calls. The optional Compose override defaults to `host.docker.internal` with `LLM_PROVIDER=none` and an empty model.

Compose passes through the provider, local Ollama URL/model, and timeout. Edit the ignored `.env` and rebuild/recreate only the API after changing these values:

```powershell
docker compose build api
docker compose up -d --no-deps api
```

This recreates only the API container with the configured environment. It adds no service or volume. Normal Spring startup validates Flyway and applies only checked-in pending migrations; no migration was pending during the current AI test.

For a host-run API, set the environment variables in the API process as usual. No database migration or volume change is needed.

The local model `qwen2.5:3b` was already installed and was not downloaded by ApplyPilot. The API's standard defaults remain `LLM_PROVIDER=none`; this laptop's ignored `.env` selects Ollama. Override `OLLAMA_MODEL` with another locally installed tag if desired. `OLLAMA_BASE_URL` is configurable but only local hosts are accepted.

## Behavior and privacy

- With `LLM_PROVIDER=none` or an empty `OLLAMA_MODEL`, saved-job prompts use deterministic templates and answer-library editing stays manual.
- If Ollama is stopped, the configured model is missing, the request times out, or the response is malformed, job prompts fall back to templates. The answer-draft button shows a controlled message and leaves manual writing available.
- For answer drafts, ApplyPilot sends the question and only the exact excerpts you selected from your own resume. It asks the model to use only those facts. The result is a draft, never saved automatically; the UI tells you to check every claim and edit before saving.
- For job questions, the local model receives the saved job title, company, skills, and a bounded excerpt of the job description. Job-page text is treated as untrusted data.
- The local adapter uses JSON mode and validates the response structure and cited evidence. This reduces unsupported output but does not replace your review.
- The API key variable is not required or used. Do not select an Ollama cloud model; this integration is intentionally limited to local endpoints.

## Verify

**Live local result (2026-12-09):** `POST /api/answer-library/draft` returned HTTP 200 for a fictional project excerpt; the 63-character draft cited the exact supplied evidence. The same JSON-mode generation returned HTTP 200 when called from inside the API container to the configured host Ollama endpoint. A first API draft request returned a controlled 503 while Ollama was warming; a retry after a successful local generation passed. No real resume text was used. The backend stub tests still cover disabled mode, request format, missing model, timeout, malformed output, unsupported evidence, and remote-host rejection. Generated drafts remain editable and are never saved automatically; review each claim before saving.

For a direct, non-candidate-data generation smoke test after installation, run:

```powershell
$body = @{ model = 'qwen2.5:3b'; stream = $false; messages = @(@{ role = 'user'; content = 'Reply with JSON only: {"ok":true}' }); format = 'json' } | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri 'http://localhost:11434/api/chat' -ContentType 'application/json' -Body $body
```

## Optional Gemini streaming for synthetic tests only

ApplyPilot's chat workspace has a Google Gemini Flash-Lite streaming adapter with structured function calling. The sample defaults are disabled; this laptop's ignored `.env` enables it only for one synthetic account. Never send real candidate data or resume excerpts to Gemini: free-tier prompts may be used to improve Google's products. The owner confirmed the project is Free tier with paid billing disabled; no paid billing or fallback is configured. Check [current models](https://ai.google.dev/gemini-api/docs/models) and [pricing/data use](https://ai.google.dev/gemini-api/docs/pricing) before future model changes.

The API requires `GEMINI_ENABLED=true`, a private `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`), and an exact test account email in `GEMINI_SYNTHETIC_EMAIL_ALLOWLIST`. The account must use a `.test`, `.example`, or `.invalid` email domain; real domains are rejected even if listed. Use only synthetic data. The API key goes in the runtime environment or an untracked local `.env`, never source control or logs. Do not expose it in terminal output. Restart only an isolated synthetic test API after setting it. Do not enable payment or upgrade billing to bypass a quota response.

Before sending a request, the server checks human-readable text/tool values for emails, phone numbers and common sensitive identity labels. Opaque IDs and dates are excluded from this scan to prevent UUIDs being mistaken for phone numbers; tests confirm sensitive text values are still blocked. Resume bytes and extracted resume text are never sent. The exact synthetic-only account gate is mandatory. Gemini tools are read-only and owner-scoped; write actions remain candidate-confirmed and handled by existing APIs. **Live synthetic result (2026-12-09):** configured key model metadata GET returned HTTP 200; synthetic chat SSE returned HTTP 200 with 3 `delta` frames, `list_saved_jobs` executed successfully and returned the synthetic saved job; final assistant reply was persisted. A synthetic non-allowlisted account received `geminiAvailable=false`. Provider tests simulate 429 and verify a quota-specific, no-paid-fallback outcome; real quota exhaustion was not induced. Key values and candidate personal data were not printed/sent.

## Local Ollama chat for private accounts — 2026-12-09

When `LLM_PROVIDER=ollama`, accounts outside the exact Gemini synthetic allowlist use local Ollama conversational AI. The model can select one read-only tool from a fixed schema; the API validates the tool and executes it under the authenticated account. Only a minimized tool summary is sent to Ollama locally. The response streams over SSE. Profile changes, job imports, resume tailoring, bundle preparation, and application tracking continue to require candidate confirmation in the chat workspace.

`GET /api/conversations/ai-status` checks `/api/tags` and reports Ollama available only when the configured model is installed. `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, and `LLM_TIMEOUT_MS` remain configurable. `LLM_RETRY_COUNT` defaults to 1 and is bounded to 0–2; `LLM_RETRY_DELAY_MS` defaults to 500 ms and is bounded to 0–3000. Only transient errors/statuses are retried; a timeout is surfaced as unavailable. If Ollama cannot be reached, deterministic account reads and non-AI workspace tools remain available. No cloud provider fallback or automatic model pull is used.

**Live local result (2026-12-09):** A fresh synthetic account received HTTP 201 registration, then `provider=ollama` and `ollamaAvailable=true`. Authenticated chat returned HTTP 200, streamed 26 deltas and `done`, persisted its reply, and executed the owner-scoped `list_applications` tool. The model was the already installed `qwen2.5:3b`; no password/token was printed. See [PHASE_TEST_REPORT.md](PHASE_TEST_REPORT.md).

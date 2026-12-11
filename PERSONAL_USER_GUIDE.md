# ApplyPilot Personal Use Guide

Updated: 2026-12-11. ApplyPilot runs locally and costs ₹0 in monthly service charges with the current local stack and Ollama installation. Do not enable paid billing or use real candidate information with Gemini. Gemini must stay guarded to authorized synthetic accounts.

## Start and stop

1. Start Docker Desktop and wait until Docker Engine is ready.
2. From PowerShell, run:

   ```powershell
   Set-Location 'C:\Users\hp\Downloads\ApplyPilot'
   .\scripts\Start-ApplyPilot.ps1
   ```

3. Open [http://localhost:5174](http://localhost:5174). The API is [http://localhost:8081](http://localhost:8081).
4. Check state with `.scriptsGet-ApplyPilotStatus.ps1`.
5. To stop safely, run `.scriptsStop-ApplyPilot.ps1`. It stops services without removing volumes. Never use `docker compose down -v`, volume prune, or database reset commands.

The startup script checks the paired backup before starting. Keep the backup folder and manifest under `%LOCALAPPDATA%\ApplyPilot\backups`; do not edit or delete the paired archive. Keep the restore-drill volumes private because they contain copies of that backup.

## Daily job workflow

1. Sign in and complete or correct your profile. Treat parsed resume fields as suggestions until reviewed.
2. Use job discovery to search permitted public sources. Verify title, company, location, posting date, and the employer application link directly; listings may expire.
3. Save a suitable job, review the explainable match and eligibility result. `UNKNOWN` means evidence is missing or ambiguous; do not assume eligible.
4. Tailor from a selected resume version. Review every change and generated PDF, download it, and confirm facts and formatting before using it.
5. Create the preparation bundle, select the exact resume version, edit answer drafts, inspect evidence references, then explicitly approve the bundle.
6. Use the application workspace/history to retain job-specific answer and resume-version snapshots. An application in `PREPARING` is not proof of employer submission.
7. On an employer site, review each form and attached file yourself. ApplyPilot does not click the employer Submit button. Record an application as `APPLIED` only after you personally confirm submission.
8. Retrieve/reuse a historical version from the application history only after checking its ID/version and downloaded document.

## AI and privacy

- Local Ollama with `qwen2.5:3b` is the private provider when installed and available. Candidate information should remain on this machine. If Ollama is unavailable, chat reports the issue; deterministic workspace features remain available.
- Gemini is optional and restricted to synthetic allowlisted accounts. Do not add your real email to the allowlist or send personal candidate details to Gemini. There is no paid fallback.
- Generated answers are editable drafts, not verified facts. Remove unsupported claims and keep evidence citations attached to statements.
- Never paste passwords, API keys, identity numbers, or unrelated sensitive data into chat.

## Resume and certification files

Use only files you own. Review parsed fields and rendered PDF page breaks. Upload official certificate documents only to your private vault; manually entered issuer and Credly links are candidate-provided until independently checked. Never assume a badge link means the certificate was authenticated.

## Chrome extension

Unpacked extension folder: `C:\Users\hp\Downloads\ApplyPilot\extension` (the folder containing `manifest.json`). For a safe manual check, create a separate Chrome profile first, visit `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select that folder. Sign in to the local ApplyPilot app and review any detected form values before using autofill. Keep existing fields/files unless you intentionally approve changes. Do not bypass CAPTCHA or portal restrictions, and never allow automation to submit the employer form. Popup/auth/live ATS checks remain NOT TESTED in the current QA report.

## Supported sources and limitations

Current code has source-linked integrations for permitted public Arbeitnow search, Greenhouse/Lever boards, RSS/Atom feeds and structured public JobPosting URL import, with manual entry fallback. Availability varies by source and postings expire. ApplyPilot does not bypass authentication, CAPTCHA, robots restrictions, or anti-bot controls. Universal ATS support is not claimed.

## Recovery and backups

The paired database dump and private resume archive must be backed up together. A database-only dump cannot recover uploaded resume files. QA restore copies are retained in separate `applypilot-qa-restore-*` volumes and must remain private. No destructive cleanup is documented or authorized here.

## Known limitations

Full release QA remains incomplete: 50 AI prompts, three full simulated-submission/history-reuse journeys across app restart, manual Chrome verification, document edge-case corpus, full accessibility/theme audit, CPU/RAM/sustained-performance measurements, and broad security fuzzing remain outstanding. See `QA_FINAL_REPORT.md` before relying on unverified behaviors.

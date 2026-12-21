# ApplyPilot user guide

Open [ApplyPilot](https://applypilot-real-free.onrender.com). Choose Create an account, enter your invited email and private invitation, and choose your own password. Invitations expire after 24 hours.

## Daily use

1. Complete your profile and add education, projects, skills and certifications. Upload a PDF or DOCX resume and review the extracted text.
2. In Autopilot select your reviewed master resume. Set roles, locations and daily limits. Enable scheduled preparation when ready.
3. Discover jobs or import a supported posting. Review eligibility and any unknown requirements. Prepare tailored PDFs and review answers in Application Bundles.
4. Download individual PDFs or select bundles for a ZIP. Only original PDFs and exported PDF versions can be downloaded.
5. Open the employer posting, review the form and submit personally. Record confirmation in ApplyPilot. Historical downloads retain the selected version.

## Windows and Chrome

Extract the Windows bridge ZIP from `local-bridge/releases` into a private permanent folder. Install Node.js 20+ and Chrome, then run `Install-ApplyPilotBridge.cmd`. Use `Start-ApplyPilotBridge.cmd login`, then `list`, `enqueue BUNDLE-UUID` and `run` with the same command. Use `status` for diagnostics. Close the bridge before restarting it. Windows protects its session with DPAPI.

Extract `extension/releases/applypilot-cloud.zip`. In Chrome open chrome://extensions, enable Developer mode and choose Load unpacked with the extracted folder. Sign in and select the approved bundle. Review all fields and attach the exact PDF. Legal declarations, CAPTCHA and MFA require your intervention. The tools never click Submit.

## Recovery and limitations

For password recovery contact the trusted workspace operator. The operator can issue a single-use 30-minute reset link using the private `issue-real-invite.mjs --reset` procedure in `deploy/realcloud/README.md`. Never send passwords or database credentials.

Render Free may sleep. Retry after a cold start. If preparation remains pending, check Autopilot status and the daily limit. Free quotas and resource gates can delay work. Browser review requires your computer. Employer layouts may require manual completion.

## Backups

The operator runs `node deploy/realcloud/recovery.mjs backup --drill` from the repository with the private configuration in the existing ApplyPilot local folder and PostgreSQL 19 tools installed. To test an existing encrypted archive use `node deploy/realcloud/recovery.mjs verify PATH`. Verification starts a temporary loopback PostgreSQL instance. Keep the original document encryption key and backup private. The drill never restores over the cloud database.

## System health and recovery

Open **System health** after signing in. The page shows your queue counts, last successful
discovery and preparation, the latest cloud tick and public feed timestamp, storage use,
resource gate and AI status. A device contact timestamp means the bridge or extension
last reached the API; it does not indicate that the tool is still running.

Use **Queue discovery refresh** to request another discovery run. Retry is available only
for your failed preparation tasks. Review tasks needing attention individually. Use
Autopilot to change scheduling preferences or resume paused work. Clearing the public
cache does not delete saved jobs. Download diagnostics for support; the report omits
account identifiers, document contents and credentials. Account exports contain private
documents and should be stored securely.

The cloud workspace works without ChatGPT or an AI subscription. Tailoring and matching
use verified local records and deterministic rules. AI is disabled on the cloud workspace.
Review all claims and unknown eligibility before approving a bundle. A cold start or
free-tier quota may delay processing. Browser review requires your Windows computer.
Employer submission remains manual.

## Independent maintenance release

The signed-in **System health** page exposes account-scoped queue and storage status,
last successful scheduling and discovery timestamps, public feed freshness and
last contact from the Windows bridge and Chrome extension. It offers bounded
preparation retries, discovery refresh, expired public-cache cleanup, account export
and sanitized diagnostics. Device contact is not a continuous online indicator.

The Windows package includes `Manage-ApplyPilotBridge.ps1` for cloud checks,
dependency repair, private state backup and isolated restore. The Chrome package records
contact when its signed-in popup opens. Reinstall the current packages to see contacts.
See [User guide](USER_GUIDE.md) and [Troubleshooting](TROUBLESHOOTING.md).

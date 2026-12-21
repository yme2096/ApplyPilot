# ApplyPilot troubleshooting

## Cloud workspace

Open **System health**. Refresh after a cold start. Check the last completed tick,
feed timestamp, task status and resource gate. A missing timestamp means no successful
activity has been recorded. If the public source is unavailable, retry discovery or
import a supported posting manually. Use Autopilot to resume only after checking
its settings. For an uncertain submission, check the employer portal and your history
before doing anything else.

If a failed preparation can be retried, check your selected master resume and profile
first. Review eligibility and generated PDFs in Application bundles. A retry never
submits an application. Download diagnostics from System health if the issue persists.
Account export is private and contains decrypted document copies.

## Windows bridge

Extract the current ZIP into a private permanent directory. Install Node.js 20+ and
Chrome. Run `Install-ApplyPilotBridge.ps1`, then `Start-ApplyPilotBridge.ps1 login`.
Use `Start-ApplyPilotBridge.ps1 status` to check the connection. Sign in again if
the session expires. Stop a running watcher with Ctrl+C before repairing or updating.

Use `Manage-ApplyPilotBridge.ps1 -Action CheckCloud` for public health and
`-Action Repair` to reinstall the packaged dependencies. To preserve the local queue
and protected session, use `-Action Backup -Path <new-private-zip>`. Verify and
extract only into a new directory with `-Action RestoreIsolated -Path <zip>
-Destination <new-directory>`. Restores never enable background review. Windows
DPAPI sessions require the original Windows user. The Chrome profile is excluded.
Install updates into a separate folder from a trusted release ZIP. Keep the old folder
until the new installation passes status and review checks.

## Backup and recovery

Cloud account exports are available under Settings and System health. They include
private documents and must be kept private. Operator-level encrypted database backup
and isolated restore instructions are in [the real workspace guide](deploy/realcloud/README.md).
Keep the original document encryption key in a separate private recovery location.
Never restore over the live database. Password recovery is operator-assisted until
an approved email delivery service is configured.

For the local fallback, see [Local development](LOCAL_DEVELOPMENT_GUIDE.md) and
[paired backup recovery](deploy/realcloud/README.md). Local Docker services require
available computer resources. Do not start a second copy against the same data volumes.

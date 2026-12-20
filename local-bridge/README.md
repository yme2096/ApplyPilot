# ApplyPilot Windows review bridge

Requires Windows, Node.js 20 or newer, and the installed Google Chrome browser.
No Docker, local model, paid service, or browser download is required.

1. Extract the ZIP into a permanent private folder.
2. Open PowerShell in that folder and run:
   `.\Install-ApplyPilotBridge.ps1`
3. Sign in privately:
   `.\Start-ApplyPilotBridge.ps1 login`
4. Approve a job-specific PDF bundle in ApplyPilot. List READY and IN_REVIEW bundles:
   `.\Start-ApplyPilotBridge.ps1 list`
5. Queue one posting after checking that the employer permits review-only automation.
   Replace the placeholder, including the brackets, with its ID from the list.
   `.\Start-ApplyPilotBridge.ps1 enqueue <bundle-UUID>`
6. Open the review queue:
   `.\Start-ApplyPilotBridge.ps1 run`

The bridge opens a separate Chrome profile. It fills supported initial forms and
attaches the exact approved PDF where possible. Use `fill` in the terminal
after manually navigating to another form page. Use `inspect` to check the
page and `close` to leave it. Review all fields yourself. CAPTCHA, MFA,
legal declarations, unsupported controls and unavailable site policies require
manual intervention. The bridge never clicks Next or Submit.

After you personally submit, `confirm` records the approved snapshot only if a
recognized confirmation is visible and you explicitly confirm the answers and
PDF match what you submitted. If confirmation cannot be recognized, record the
result manually in ApplyPilot. Never retry a possibly submitted application
without checking the employer portal first.

`watch` checks pending bundles every 30 minutes. New postings require
individual `enqueue` authorization. Stop the watcher with Ctrl+C before running
another command. ApplyPilot pause/stop blocks further filling. Use `disable`
to turn off watch mode and `forget` to revoke the saved session.

For optional sign-in startup, run `.\Install-ApplyPilotBridge.ps1 -StartAtLogin`.
This creates a per-user Startup shortcut to `resume`. It resumes queued work
and an explicitly enabled watcher. Remove the shortcut from the Windows Startup
folder to disable sign-in startup. The bridge does not run while the PC is off.

Refresh tokens and approval details are protected with Windows user DPAPI in
`%LOCALAPPDATA%\ApplyPilot\browser-bridge`. The dedicated Chrome profile and
local queue are stored there. No password is stored. An interrupted open review
is moved to ATTENTION on restart and requires explicit reauthorization.

## Daily checks and recovery

Run these from the installation folder. Use the Windows account that installed the bridge.

- `.\Start-ApplyPilotBridge.ps1 status` checks local state, pending counts, protected session readability and cloud health. A free host may take a minute to wake up.
- `.\Start-ApplyPilotBridge.ps1 list` checks the authenticated cloud queue against history.
- `.\Start-ApplyPilotBridge.ps1 verify <bundle-UUID>` verifies the approved PDF and account connection without opening the employer site.
- To restart, first press Ctrl+C in the bridge window and then run `.\Start-ApplyPilotBridge.ps1 restart`. A second live instance is refused. After a crash a verified stale lock is recovered automatically. An unrecognized lock is preserved. Check Task Manager for the PID in `bridge.lock` before intervening.
- On an expired session, run `.\Start-ApplyPilotBridge.ps1 login`. Sign-in turns off the watcher until you explicitly run `watch` again.
- For ATTENTION entries, check the employer portal and ApplyPilot history before considering another review. If already submitted, record it manually in the application bundle. Never repeat a submission when the outcome is uncertain.
- Keep the local folder private. The queue and the dedicated per-account Chrome profiles are retained across restarts. Signing out with `forget` does not delete them.

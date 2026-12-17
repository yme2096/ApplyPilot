# Real-user free workspace

This deployment uses the separate `applypilot_real` database, a new document encryption key,
and email-bound, single-use invitations. The synthetic pilot and its keys remain independent.
AI providers and automatic employer submission are disabled. Tailoring runs locally in the
backend from candidate-confirmed information. Document contents are encrypted with AES-GCM
in PostgreSQL. Keep the encryption key in the service's secret configuration and a separate
private recovery copy. Losing it makes stored documents unreadable.

The deployed workspace is [ApplyPilot](https://applypilot-real-free.onrender.com).
The nightly function runs at 23:00 India time. It refreshes the public Arbeitnow feed
and wakes the bounded preparation queue. The scheduler's database role is restricted
to the public feed table using `provision-feed.sql`. Greenhouse and Lever board searches
and supported posting-link imports are available on demand. Public board identifiers
are displayed as supplied by the board URL.

## Registration

An operator issues a 24-hour invitation for the recipient's email address. Deliver the token
through a trusted channel controlled by that recipient. An invitation is proof of possession
of the token, and email ownership depends on that delivery. There is no public self-signup
or automatic email delivery. To issue an invitation from a private Windows terminal, set
`APPLYPILOT_INVITE_EMAIL` without recording it in shell history, install dependencies with
`npm ci` in `deploy/cardless/schedule`, and run:

```powershell
node deploy/cardless/schedule/issue-real-invite.mjs <absolute-private-db-url-file> <new-private-token-file>
```

Use a private, access-controlled directory outside the repository for both files. The first
file contains the isolated real database connection URL. The second is created exclusively.
Never share the database file. Give only the token to its intended recipient.

## Candidate workflow

Register with the invited email and token, complete the profile, confirm skills and upload
a resume. Review the extracted text and select the reviewed master version in Autopilot.
Set target roles, locations, internship preferences and a daily preparation limit, then
explicitly enable scheduled preparation. Review each generated PDF and answers before
marking a bundle ready. The scheduler checks eligibility and leaves uncertain cases for
review. The application never submits to an employer automatically.

Build the cloud extension with `npm ci` and `npm run build:cloud` in `extension`.
Load the generated `extension/cloud` directory as an unpacked Chrome extension.
The build accepts an exact `APPLYPILOT_CLOUD_ORIGIN` if the service URL differs.
Sign in to the extension and select the approved bundle before filling a supported form.
Review legal questions and the attachment, then submit manually on the employer site.
Record the confirmed submission in ApplyPilot to preserve its exact resume and answers.

## Limits and recovery

Invitations are limited to 25 accounts, with a 32 MiB encrypted document limit per account
and 512 MiB across accounts. Database storage also includes metadata, feed snapshots and
indexes. Monitor the Neon free quota and Render workspace usage. Render Free sleeps when
idle and has cold starts. The scheduled function wakes it; delays and provider quotas can
interrupt preparation. No paid resources or billing upgrades are configured. Export needed
documents before reaching free-tier limits. Account deletion requires the current password
and removes that account's documents and history.

Password-reset email requires an SMTP service and is not configured in this deployment.
For operator-assisted recovery, verify the recipient through a trusted channel and run
the same private command with `--reset` after the output path. The resulting private
file contains a single-use recovery link valid for 30 minutes. Deliver it only to
the verified account owner.
Real employer submission and live employer form compatibility remain unverified.
The extension was verified in an isolated Chromium profile against a controlled form.

## Verification

The live two-account test passed registration, document and bundle isolation (404),
PDF parsing and hash-preserving download, scheduled tailoring, application snapshots,
dashboard and follow-up retrieval. A public Figma Greenhouse posting imported once
and was rejected as a duplicate on repeat. A scheduled function delivery refreshed
the public feed and completed the backend tick. Its daily schedule was restored
after the test. All temporary accounts were deleted through the account endpoint.

The final authentication build passed login, profile retrieval, uninvited signup
denial, encrypted database storage and exact PDF download. Eight invalid logins
returned 401 and the ninth returned 429. The original socket-only limit had
fragmented across Render ingress peers, so the final build adds shared and
email-scoped limits. Tests used synthetic accounts only.

The final evidence guard rechecks ownership and current source excerpts and includes
only directly supported saved answers in automatic drafts. A live synthetic test
retained a supported answer and excluded an unsupported claim. Candidates must
review all drafts and legal declarations.

# ApplyPilot release

Render deployed commit `9c92ded` to https://applypilot-real-free.onrender.com. The health endpoint returned HTTP 200 with status UP. The subsequent documentation and smoke-test commit `c45b3db` leaves application code unchanged.

## Verification

- PASS: Full Maven test command.
- PASS: Live synthetic registration, resume parsing and hash-preserving download, cross-user document and bundle denial, controlled preparation, answer evidence checks, dashboard, follow-up and isolated Chromium extension fixture attachment. Synthetic account cleanup succeeded.
- PASS: Encrypted PostgreSQL archive validation and isolated restoration through PostgreSQL 19. No cloud restore was performed.
- PASS: Nightly scheduler unit tests and bounded cold-start retries. The updated Neon function deployment was requested and returned pending. Unattended delivery after this update remains NOT TESTED.
- NOT TESTED: Actual employer submission and live candidate autofill. Submission remains candidate-controlled.

The private registration invitation was renewed for 24 hours. Its token is in the private ApplyPilot configuration folder under LocalAppData, in the newest registration-invite file. Keep it private.

## Packages and daily use

See [USER_GUIDE.md](USER_GUIDE.md). Packages are in `extension/releases/applypilot-cloud.zip` and `local-bridge/releases/applypilot-windows-bridge.zip`.

The previous Render deployment remains in deployment history for rollback. Free-tier cold starts and resource limits can delay processing. Preserve the encryption key alongside the private backup recovery materials.

## Maintenance release verification

- IMPLEMENTED: Account-scoped system dashboard, bounded failed-preparation retries,
  discovery refresh, expired public-cache cleanup, diagnostics and device contact timestamps.
  V24 adds the contact table without modifying existing records.
- PASS: Backend Maven suite and focused MaintenanceControllerTest; frontend production
  build and two dashboard tests; extension cloud build and 30 tests; bridge 9 tests
  including a controlled Chrome fixture; scheduler 7 tests.
- PASS: Synthetic Windows bridge backup, isolated restore, hash comparison and rejection
  of an existing destination. No real bridge state was used.
- NOT TESTED: Live device contact from a newly installed package and live dashboard
  controls against a real candidate account.

## Deployed maintenance release

Commit `2138c2e` is live on the existing free Render service at
https://applypilot-real-free.onrender.com. Deployment `dep-dckcqdom7kps73csm77g`
reached live. No paid resources or new services were created.

- PASS: API health and frontend HTTP 200.
- PASS: Synthetic live maintenance smoke. Registration 201, unauthenticated status 401,
  authenticated status 200, device contact 200, contact status 200, unknown device 400,
  diagnostics 200, unknown task retry 409, synthetic cleanup 204.
- PASS: Backend reports 173 tests, zero failures or errors. Focused dashboard tests 2,
  extension tests 30, bridge tests 9 and scheduler tests 7. Frontend and extension builds passed.
- PASS: Both release ZIP contents verified. Synthetic bridge backup and isolated restore
  preserved file hashes and refused an existing destination.
- NOT TESTED: Live use of the newly packaged tools by the registered candidate.
  Real employer autofill and submission remain unverified and candidate-controlled.

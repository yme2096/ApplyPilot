# Cardless cloud pilot

The [public synthetic pilot](https://applypilot-cardless-pilot.onrender.com) is deployed on Render Free in Singapore. Deployment and synthetic smoke tests passed on 17 December 2026. Keep personal data local.

The pilot uses Neon Free for PostgreSQL and a scheduled public job feed. A single Render Free Docker web service can run the React UI, Spring API and private document parser together. This keeps the parser off the public network. It is a best effort synthetic pilot. See [provider limits](PROVIDERS.md).

## What runs

The Neon Function refreshes the documented Arbeitnow feed nightly at 23:00 India time. The database stores one bounded response. The web app reads this cache and can prepare applications using its existing services. It uses PostgreSQL for rate limits and encrypted document bytes. The local filesystem remains the default outside the cardless profile.

The web service sleeps when idle. A scheduled authenticated tick can wake it to process a bounded amount of preparation work when configured. Render free capacity and memory guards can prevent work. Real employer submissions, browser execution, arbitrary remote imports and external AI are disabled in the pilot. The existing local extension and browser worker remain available in the local setup. Continuous overnight browser automation and private model inference require another available runtime and are not guaranteed at ₹0.

## Deploy with a free Render workspace

Build from the repository root using `deploy/cardless/Dockerfile` and `deploy/cardless/Dockerfile.dockerignore`. Choose a Free web service and refuse any request for a payment method or billing activation. Do not enable paid disks, workers, build overages or automatic upgrades. Use the same origin for UI and API.

Set these runtime secrets in the provider's secret settings. Never commit them or place them in a frontend build.

- `CARDLESS_DB_HOST` and `CARDLESS_DB_PASSWORD` for the isolated synthetic database and its `pilot_synthetic` role.
- `CARDLESS_JWT_SECRET`, `CARDLESS_DOCUMENT_KEY`, `CARDLESS_TICK_SECRET` and `CARDLESS_INVITE` as independent random secrets. The document key must be 32 bytes encoded in Base64. Back it up separately to recover documents.
- Render supplies `RENDER_EXTERNAL_URL` and `PORT`. Check that the origin has no trailing slash.

The app activates the cardless profile and runs additive Flyway migrations against the configured synthetic database. Do not point it at the personal database. New registrations require an invitation and an `@example.test` address. Use fictional data only. The invitation is currently supplied via the registration form.

After deploying and checking `/api/live` and `/api/health`, configure the Neon Function with `RENDER_ORIGIN` set to the exact HTTPS Render origin and `CARDLESS_TICK_SECRET` matching the web service. The function sends only an authenticated tick and an idempotency digest. Follow [scheduler setup](schedule/README.md). Never enable real employer submission.

## Pilot verification

Run `node deploy/cardless/smoke.mjs` with `CARDLESS_INVITE` in the process environment and `RENDER_ORIGIN` set to the verified service origin. Run it again with `--verify-only` after a restart. The script checks the pilot marker before creating synthetic records.

The database and storage keys are needed for recovery. Original files are encrypted with AES-GCM, while profile fields, extracted text and answers remain accessible to the application and authorized database roles. Keep real candidate data local until a separate privacy and migration decision.

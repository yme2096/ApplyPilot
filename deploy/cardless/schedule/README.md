# Nightly discovery on Neon

This function reads the [public Arbeitnow job feed](https://www.arbeitnow.com/blog/job-board-api) once each night at 23:00 India time. It keeps one successful response for ApplyPilot’s existing job parser. No profile, search phrase or document is sent to the job source. An invalid response leaves the last successful copy in place.

## Package and deploy

Use only the isolated Free project in a [supported region](https://neon.com/docs/compute/functions/overview) with the cardless schema installed. From this folder on Node 24, run the following in PowerShell.

```powershell
npm ci --ignore-scripts
npm test
npm run build
Compress-Archive -LiteralPath dist/index.mjs -DestinationPath dist/nightly.zip -Force
```

1. Give a dedicated login on `applypilot_synthetic` schema usage and only `SELECT, INSERT, UPDATE` on `public.cardless_public_feed`. Ensure it has no role membership granting access to candidate tables. Set its pooled Neon connection URL as the private [function variable](https://neon.com/docs/compute/functions/environment-variables) `CARDLESS_FEED_URL`. The code requires TLS verification. It never falls back to the injected owner connection.
2. [Deploy](https://neon.com/docs/compute/functions/deploy) `dist/nightly.zip` to this branch as `nightly`, runtime `nodejs24`. The archive contains only the bundled `index.mjs` at its root. Omit both Render variables until the isolated Java service is available. To enable the queue tick, set `RENDER_ORIGIN` to the service's exact HTTPS origin ending in `.onrender.com` without a trailing slash and set `CARDLESS_TICK_SECRET` to the same private random value as Java. Retain `CARDLESS_FEED_URL` on redeploy. Keep all values out of Git and terminal history.
3. Use [trigger.json](trigger.json) as the body of a [scheduled trigger](https://neon.com/docs/compute/functions/triggers/schedule) on that branch. Update an existing trigger by ID instead of creating duplicates. Disable it in Neon to stop scheduling. No laptop process, Actions runner or keepalive is needed.

## Verify

Public `GET /health` confirms only handler liveness. It never queries the database. A public `POST /cron` must return 401 even with a forged trigger header. The deployed Neon proxy strips these headers and adds them to genuine deliveries. Do not expose this handler on any other runtime.

Check the scheduled delivery logs and query only aggregate evidence.

```sql
SELECT fetched_at, entry_count, octet_length(payload) AS bytes
FROM cardless_public_feed WHERE source = 'arbeitnow';
```

The handler bounds decoded bytes, rejects redirects and returns 503 for private deployment errors. [Delivery retries](https://neon.com/docs/compute/functions/triggers/overview) skip refreshing a snapshot newer than the schedule occurrence. The optional Java request carries a stable invocation digest for deduplication. A job feed refresh alone does not prove that Java ran, documents were prepared or a browser executed. No employer submission endpoint is called.

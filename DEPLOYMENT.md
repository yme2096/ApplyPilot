# Cloud-first deployment and local operations

The active plan is the [cardless pilot](deploy/cardless/README.md) with [provider comparisons](deploy/cardless/PROVIDERS.md). Oracle registration required a card and that strategy is retired. The historical VM instructions below remain for reference. The Neon function is deployed and its scheduled public feed has been verified. The web application has been tested locally against the isolated Neon database. Public web hosting remains pending Render workspace selection.

## Current state

Use the [private VM deployment guide and provider comparison](deploy/always-free/README.md) for the ₹0 pilot. The target is one unupgraded Oracle Always Free A1 VM with 2 OCPUs, 12 GB RAM and a separate persistent data disk. Start with a clean synthetic environment. Keep the laptop as the authoritative data store until the owner approves a separate migration. The existing public Caddy profile is independent of the SSH-only pilot. Never combine the three Compose projects.

### Validation on 15 December 2026

| Check | Result | Evidence and scope |
| --- | --- | --- |
| Compose configurations | PASS | `sh deploy/always-free/vm.sh check` and `sh deploy/always-free/vm.sh check ai` succeeded with Git for Windows shell. Both resolved configurations restrict published ports to VM loopback. |
| Repeatable offline tests | PASS 10/10 | `node --test deploy/always-free/config.test.mjs deploy/always-free/smoke.test.mjs` covers two rendered topologies, shell syntax and synthetic low-memory transitions, and seven simulated client scenarios. No cloud credentials needed. |
| Linux memory parser | PASS | `watch-memory.sh --sample` in the existing Redis Alpine container with synthetic available memory of 1,700 / 2,000 / 2,304 MiB produced CRITICAL / CRITICAL / NORMAL. This mode never connects to Redis. Live VM heartbeat writes remain unverified. |
| Image compatibility | PASS for manifests only | Registry indexes for Maven/Temurin, Java runtime, Node, Nginx, Python, PostgreSQL, Redis, Playwright and Ollama advertised Linux Arm64. The PyMuPDF 1.25.5 release includes an aarch64 wheel. |
| Proxy syntax | PASS | `nginx -t` with the pilot server block in a temporary config on the existing local Nginx 1.27.5 instance. No live config replacement or reload. |
| Document parsing | PASS locally | Existing worker `POST /v1/resumes/parse-raw?filename=synthetic.pdf` returned HTTP 200 for the shared 721-byte synthetic PDF. The name was extracted and `needsReview` was true. File SHA-256 `a3fd130fd7b48b75335baadf8effd423a0c58b5d31bf1f3f85933b8e4aefcd08`. No database write. |
| Provisioning and native VM validation | BLOCKED | No approved VM target or configured OCI access. No account, billing, tenant, storage or networking changes. Laptop RAM was below the existing stack startup floor. |
| Native builds, live VM smoke, offline inference, overnight runs and recovery | NOT TESTED | The smoke client uses simulated responses in the offline suite. Actual VM, queue, disk and inference results require a separate run on the approved target. No employer submission is enabled. |

## Local startup and health checks

Use [LOCAL_DEVELOPMENT_GUIDE.md](LOCAL_DEVELOPMENT_GUIDE.md) and its guarded PowerShell scripts for the existing local installation. The primary database reached V16 before this pilot. The local scripts use the Windows backup directory, existing named volumes and Windows memory watcher. The shutdown script uses `docker compose stop` and retains containers and volumes.

Do not substitute `docker compose down -v`, volume removal, or database reset commands. The anonymous API readiness route is `http://localhost:8081/api/health`; the local web app is `http://localhost:5174`. Ollama is optional and disabled by default.

The API exposes anonymous `GET /api/health`, which checks PostgreSQL, Redis, and the document worker and returns 200/503 with a bounded response. Compose uses this endpoint for the API container healthcheck. The separate E2E Compose stack has its own healthcheck and isolated volumes.

## PostgreSQL backup and recovery

Historical verified database backup: `C:\Users\hp\AppData\Local\ApplyPilot\backups\applypilot-pre-phase5-20261103-182146.dump`. Its custom archive was independently accepted by `pg_restore --list`; the earlier isolated restore matched Flyway V11 and the recorded counts. Use `pwsh -NoProfile -File .\scripts\Backup-ApplyPilot.ps1` to create new timestamped database and resume-volume archives plus SHA-256 metadata. The script refuses to overwrite prior backups.

The local paired restore drill is recorded in [QA_FINAL_REPORT.md](QA_FINAL_REPORT.md). Store backups outside database volumes with restricted access and encryption appropriate to the data. Test restores only on isolated storage. The VM needs its own verified recovery drill.

## Change and incident procedure

- Before any schema migration, verify database health, current Flyway version, available storage, and a validated backup archive. Apply migrations through normal Flyway/API startup only; never edit Flyway history manually.
- For a failed API or worker, inspect container state and redacted logs first. Restart only the affected existing service. Do not remove/recreate data volumes.
- Preserve logs without access tokens, passwords, resume text, or application answers. Record timestamps, service names, status codes and non-sensitive correlation IDs.
- After a change, run backend/frontend/extension suites and production builds, validate Compose configuration, and perform protected-route and web-header smoke checks.

## Production gaps

The public production topology is prepared but undeployed. There is no configured cloud secret manager, external monitoring, automated encrypted off-host backup or cloud recovery evidence. Historical local regression and security findings are recorded in [QA_FINAL_REPORT.md](QA_FINAL_REPORT.md). ApplyPilot is not production-ready.

## Production deployment profile (prepared; NOT DEPLOYED)

`docker-compose.production.yml` is a separate deploy profile. It publishes only Caddy ports 80/443, keeps PostgreSQL/Redis/API/worker unpublished, separates internal service and edge networks, mounts persistent volumes, applies resource/pid limits and bounded log rotation, and requires image references pinned by digest. Caddy obtains and renews public TLS certificates when the domain's DNS and firewall are correctly configured. The frontend's `/healthz` endpoint and API's anonymous `/api/live` liveness endpoint are distinct from `/api/health` readiness.

The release workflow runs backend/frontend/extension/worker tests, isolated browser E2E/performance/recovery, Maven Trivy policy, Python `pip-audit`, and frontend/extension `npm audit`. Image publication depends on the security job and the other release gates and runs only for a `v*` tag; the workflow uploads immutable API/web/worker image digests. The workflow has been YAML-validated locally but has not been run by GitHub Actions. It does not deploy to a server. Deployment still requires an approved host/provider, domain/DNS, firewall, pinned Caddy/PostgreSQL/Redis image digests, a private secrets directory, SMTP relay, encrypted off-host backup target, and an authorized migration window.

On the deployment host, create `.env.production` from `PRODUCTION.env.example` and set exact immutable image digests and domain values. Create the secret files listed under `secrets/`: `postgres_password`, `jwt_secret` (at least 32 random bytes), `redis_password`, `redis_acl` (Redis ACL containing the same password), `smtp_username`, and `smtp_password`; restrict host permissions to the deployment operator. Compose mounts Spring property secrets through `SPRING_CONFIG_IMPORT=configtree:`. Docker Compose file-backed secrets are read-only host file mounts, not a cloud secret manager; protect the host and disk encryption accordingly. Validate before deployment with `docker compose -f docker-compose.production.yml --env-file .env.production config --quiet`. Never point this profile at the existing local development volumes.

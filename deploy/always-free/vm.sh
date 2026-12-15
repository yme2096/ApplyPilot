#!/bin/sh
# Invoke from a clean checkout on the approved VM. Never load the laptop's .env.
set -eu
cd "$(dirname "$0")"
action=${1:-check}
variant=${2:-base}
case "$variant" in
    base|ai) ;;
    *) echo "Expected base or ai" >&2; exit 2 ;;
esac

stack() {
    if [ "$variant" = ai ]; then set -- -f compose.ai.yaml "$@"; fi
    docker compose --env-file /dev/null -p applypilot-cloud-synthetic -f compose.yaml "$@"
}

case "$action" in
    check) stack config --quiet; exit ;;
    status) stack ps; exit ;;
    stop) variant=ai; stack stop --timeout 60; exit ;;
    start|build) ;;
    *) echo "Usage: sh vm.sh {check|build|start|status|stop} [base|ai]" >&2; exit 2 ;;
esac

fail() { echo "$1" >&2; exit 1; }
[ "$(uname -s)" = Linux ] && [ "$(id -u)" = 0 ] || fail "Use root on the dedicated Linux VM."
[ -z "${DOCKER_HOST:-}" ] && [ "$(docker context show)" = default ] || fail "Use the local Docker engine."
[ "$(docker version --format '{{.Server.Version}}' | cut -d. -f1)" -ge 28 ] || fail "Docker Engine 28+ required for loopback publishing."
mountpoint -q /srv/applypilot || fail "Private disk is not mounted."
state=/srv/applypilot/cloud-synthetic
[ ! -L "$state" ] && [ "$(cat "$state/.initialized")" = cloud-synthetic-v1 ] || fail "Wrong or uninitialized disk."
for dir in postgres uploads redis receipts ollama secrets; do
    [ -d "$state/$dir" ] && [ ! -L "$state/$dir" ] || fail "Missing or invalid storage directory."
done
for key in db_admin db_password redis_password redis_acl watch_password jwt_secret fixture_token; do
    [ -s "$state/secrets/$key" ] || fail "Missing private key file."
done
if [ -e "$state/.started" ] || [ -e "$state/postgres/PG_VERSION" ]; then
    [ "$(cat "$state/postgres/PG_VERSION")" = 16 ] || fail "Expected the existing PostgreSQL 16 store."
fi
free_mib=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
[ "$free_mib" -ge 2500 ] || fail "Insufficient available VM RAM for build or startup."
stack config --quiet
if [ "$action" = build ]; then
    COMPOSE_PARALLEL_LIMIT=1
    export COMPOSE_PARALLEL_LIMIT
    stack build
    exit
fi
if [ "$variant" = ai ]; then
    [ "$free_mib" -ge 4608 ] || fail "Ollama requires at least 4608 MiB available."
    [ -s "$state/ollama/models/manifests/registry.ollama.ai/library/qwen2.5/3b" ] || fail "Approved offline model not staged."
fi
stack up -d --no-build --wait --wait-timeout 300
[ "$(cat "$state/postgres/PG_VERSION")" = 16 ] || fail "Expected PostgreSQL 16 after startup."
touch "$state/.started"
stack exec -T redis sh -ec 'export REDISCLI_AUTH=$(cat /run/secrets/redis_password)
    key=applypilot:agent:host-resource
    ttl=$(redis-cli TTL "$key")
    [ "$ttl" -gt 0 ] && [ "$ttl" -le 30 ] || exit 1
    redis-cli GET "$key"' || fail "Resource monitor has no fresh heartbeat. Check memory-watch."

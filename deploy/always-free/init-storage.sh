#!/bin/sh
# First use on the dedicated Linux VM only. Never mount, format or adopt an existing store.
set -eu
umask 077
disk=/srv/applypilot
state=$disk/cloud-synthetic

[ "$(id -u)" = 0 ] && [ "$(uname -s)" = Linux ] || {
    echo "Run on the dedicated Linux VM as root." >&2
    exit 1
}
mountpoint -q "$disk" && [ ! -L "$disk" ] || {
    echo "A separate data disk must already be mounted at $disk." >&2
    exit 1
}
command -v openssl >/dev/null
command -v sha256sum >/dev/null
# mkdir without -p refuses an existing directory, including an incomplete setup.
mkdir "$state"
mkdir "$state/postgres" "$state/redis" "$state/uploads" "$state/receipts" "$state/ollama"
chown 10001:10001 "$state/uploads"
mkdir "$state/secrets"
cd "$state/secrets"
for key in db_admin db_password redis_password watch_password jwt_secret fixture_token; do
    value=$(openssl rand -hex 32)
    [ "${#value}" = 64 ]
    printf '%s' "$value" > "$key"
done
unset value
app_hash=$(sha256sum redis_password)
watch_hash=$(sha256sum watch_password)
printf 'user default on #%s ~* &* +@all -@admin -flushall -flushdb -shutdown\n' "${app_hash%% *}" > redis_acl
printf 'user monitor on #%s ~applypilot:agent:host-resource +setex\n' "${watch_hash%% *}" >> redis_acl
# Compose uses file bind mounts. The two parent directories are root-only (0700).
# Different container UIDs need read access to their individual read-only mounts.
chmod 0444 db_admin db_password redis_password watch_password jwt_secret fixture_token redis_acl
printf '%s\n' cloud-synthetic-v1 > "$state/.initialized"
echo "Created private synthetic storage. No services have been started."

#!/bin/sh
set -eu

# Native Linux VM only. Do not use a Docker Desktop VM's reading for Windows.
next_state() {
    awk -v last="$1" '
        $1 == "MemAvailable:" && $2 ~ /^[0-9]+$/ && $3 == "kB" {
            count++
            if ($2 >= 2304 * 1024) normal = 1
            else if ($2 >= 1792 * 1024 && last == "NORMAL") normal = 1
        }
        END { print (count == 1 && normal ? "NORMAL" : "CRITICAL") }
    '
}

# Exercise the same parser offline without a Redis connection or an override in the watcher.
if [ "${1:-}" = "--sample" ]; then
    next_state "${2:-CRITICAL}"
    exit
fi

REDISCLI_AUTH=$(cat /run/secrets/watch_password)
export REDISCLI_AUTH
last=CRITICAL
while :; do
    state=$(next_state "$last" < /proc/meminfo) || state=CRITICAL
    reply=$(timeout 3 redis-cli --raw -h redis --user monitor SETEX applypilot:agent:host-resource 30 "$state") || reply=
    if [ "$reply" = OK ]; then
        last=$state
    else
        # A missed heartbeat must never carry NORMAL through a reconnect.
        last=CRITICAL
    fi
    sleep 10
done

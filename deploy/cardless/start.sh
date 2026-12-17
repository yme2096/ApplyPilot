#!/bin/bash
set -eu
umask 077
cd /app

export SERVER_PORT="${PORT:-10000}"
if ! [[ "$SERVER_PORT" =~ ^[1-9][0-9]{0,4}$ ]] || (( SERVER_PORT > 65535 )); then
    echo 'Invalid web service port.' >&2
    exit 1
fi
worker_port=8000
if [ "$SERVER_PORT" = "$worker_port" ]; then worker_port=8001; fi
export WORKER_URL="http://127.0.0.1:$worker_port"
export SPRING_PROFILES_ACTIVE="${SPRING_PROFILES_ACTIVE:-cardless}"

# Drain Spring requests before closing the local document worker.
worker_pid=
api_pid=
shutdown() {
    trap '' TERM INT
    for pid in "$api_pid" "$worker_pid"; do
        if [ -n "$pid" ]; then
            kill -TERM "$pid" 2>/dev/null || true
            wait "$pid" 2>/dev/null || true
        fi
    done
}
trap shutdown EXIT
trap 'exit 0' TERM INT

# The worker needs neither database credentials nor the document encryption key.
env -i PATH="$PATH" HOME=/tmp MALLOC_ARENA_MAX=2 PYTHONDONTWRITEBYTECODE=1 \
    python -m uvicorn app:app --host 127.0.0.1 --port "$worker_port" --workers 1 \
    --no-access-log --no-proxy-headers --log-level warning --limit-concurrency 3 \
    --timeout-graceful-shutdown 5 &
worker_pid=$!

# Reserve memory for native buffers, Python and document parsing within 512 MiB.
"$JAVA_HOME/bin/java" -Xms48m -Xmx176m -Xss512k \
    -XX:+UseSerialGC -XX:ActiveProcessorCount=1 -XX:TieredStopAtLevel=1 \
    -XX:MaxMetaspaceSize=112m -XX:ReservedCodeCacheSize=32m -XX:MaxDirectMemorySize=24m \
    -XX:+ExitOnOutOfMemoryError -Djava.awt.headless=true -Dio.netty.eventLoopThreads=2 \
    -jar /app/app.jar --spring.main.banner-mode=off --server.shutdown=graceful \
    --spring.lifecycle.timeout-per-shutdown-phase=8s --server.tomcat.threads.max=8 \
    --server.tomcat.threads.min-spare=1 --server.tomcat.max-connections=32 \
    --spring.datasource.hikari.maximum-pool-size=3 --spring.datasource.hikari.minimum-idle=0 &
api_pid=$!

# Let the platform restart the container if either child exits unexpectedly.
wait -n "$api_pid" "$worker_pid" || exit $?
exit 1

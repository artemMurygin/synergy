#!/bin/sh
set -eu

cd /app

WAIT_TIMEOUT="${WAIT_TIMEOUT:-600}"

if [ -z "${POSTGRES_URL:-}" ]; then
    echo "error: POSTGRES_URL is not set" >&2
    exit 1
fi

pg_url_part() {
    node -e '
        try {
            const url = new URL(process.env.POSTGRES_URL);
            console.log(process.argv[1] === "host" ? url.hostname : url.port || "5432");
        } catch {
            console.error("error: POSTGRES_URL is not a valid URL");
            process.exit(1);
        }
    ' "$1"
}

wait_for() {
    name="$1"
    host="$2"
    port="$3"
    deadline=$(($(date +%s) + WAIT_TIMEOUT))
    echo "waiting for $name at $host:$port"
    until nc -z -w 2 "$host" "$port" 2>/dev/null; do
        if [ "$(date +%s)" -ge "$deadline" ]; then
            echo "error: $name is not available after ${WAIT_TIMEOUT}s" >&2
            exit 1
        fi
        sleep 2
    done
    echo "$name is available"
}

PG_HOST="$(pg_url_part host)"
PG_PORT="$(pg_url_part port)"

wait_for postgres "$PG_HOST" "$PG_PORT"
wait_for redis "${REDIS_HOST:-localhost}" "${REDIS_PORT:-6379}"

echo "start migrations"
node -e '
    const { migrate } = require("./dist/database/postgres/migrator.js");
    migrate(process.env.POSTGRES_URL).then(
        () => console.log("migrations done"),
        (error) => {
            console.error("migrations failed", error);
            process.exit(1);
        },
    );
'

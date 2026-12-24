#!/bin/bash
# Play with friends anywhere, hosted from this Mac: builds the game, starts the server, opens a
# throwaway Cloudflare tunnel and prints the link to send. Ctrl-C ends everything.
#   scripts/share.sh            uses port 8787; PORT=9000 scripts/share.sh for another
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-8787}"
LOGS="$(mktemp -d "${TMPDIR:-/tmp}/haboku-share.XXXXXX")"
SERVER=""
TUNNEL=""

cleanup() {
  trap - EXIT INT TERM
  [ -n "$TUNNEL" ] && kill "$TUNNEL" 2>/dev/null || true
  [ -n "$SERVER" ] && kill "$SERVER" 2>/dev/null || true
  wait 2>/dev/null || true
  rm -rf "$LOGS"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

fail() {
  echo "$1" >&2
  exit 1
}

command -v bun >/dev/null || fail "Bun is missing. Install it with: brew install oven-sh/bun/bun"
command -v cloudflared >/dev/null || fail "cloudflared is missing. Install it with: brew install cloudflared"
if curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$PORT/"; then
  fail "Something is already running on port $PORT. Stop it, or pick another: PORT=9000 scripts/share.sh"
fi

[ -d node_modules ] || bun install --frozen-lockfile
echo "Building..."
bun run build >"$LOGS/build.log" 2>&1 || { cat "$LOGS/build.log" >&2; fail "The build failed."; }

# Only the tunnel needs to reach it, not everybody else on this Wi-Fi.
HOST=127.0.0.1 PORT="$PORT" NODE_ENV=production bun src/server/index.ts >"$LOGS/server.log" 2>&1 &
SERVER=$!
for _ in $(seq 1 50); do
  curl -sf -o /dev/null --max-time 1 "http://127.0.0.1:$PORT/api/health" && break
  kill -0 "$SERVER" 2>/dev/null || { cat "$LOGS/server.log" >&2; fail "The server did not start."; }
  sleep 0.2
done

echo "Opening the tunnel..."
# An empty config: named-tunnel settings in ~/.cloudflared would otherwise break a quick one.
: >"$LOGS/empty.yml"
cloudflared tunnel --config "$LOGS/empty.yml" --no-autoupdate --url "http://127.0.0.1:$PORT" >"$LOGS/tunnel.log" 2>&1 &
TUNNEL=$!
URL=""
for _ in $(seq 1 150); do
  URL="$(grep -Eo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOGS/tunnel.log" | head -1 || true)"
  # The address is announced before it works; wait until an edge has picked up.
  [ -n "$URL" ] && grep -q 'Registered tunnel connection' "$LOGS/tunnel.log" && break
  kill -0 "$TUNNEL" 2>/dev/null || { cat "$LOGS/tunnel.log" >&2; fail "The tunnel did not open."; }
  sleep 0.2
done
[ -n "$URL" ] || { cat "$LOGS/tunnel.log" >&2; fail "The tunnel gave no address."; }

# Keep the Mac awake for as long as this script runs.
command -v caffeinate >/dev/null && caffeinate -i -w $$ &

cat <<MSG

  Send this to your friends, and open it yourself:

      $URL

  Open a room there and share its link. A new address can take a few seconds to work.
  The link dies with this window: press Ctrl-C to stop.

MSG

while kill -0 "$SERVER" 2>/dev/null && kill -0 "$TUNNEL" 2>/dev/null; do sleep 1; done
tail -20 "$LOGS/server.log" "$LOGS/tunnel.log" >&2
fail "The server or the tunnel stopped."

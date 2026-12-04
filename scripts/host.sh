#!/usr/bin/env bash
# Host Vigil from this computer through an ngrok tunnel (macOS / Linux).
#
#   1. Install Python 3.11+, Node 20+ and ngrok (https://ngrok.com/download).
#   2. ngrok config add-authtoken <your token>      (free account, once)
#   3. Claim your free static domain in the ngrok dashboard (Domains), e.g. my-vigil.ngrok-free.app
#   4. Put VIGIL_PUBLIC_URL=https://my-vigil.ngrok-free.app in server/.env (copy .env.example first)
#   5. ./scripts/host.sh
#
# The site, API and camera page are then live at that https address until you press Ctrl+C.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

for cmd in python3 npm ngrok; do
  command -v "$cmd" >/dev/null || { echo "Missing $cmd. Install it first (see the top of this script)."; exit 1; }
done
[ -f server/.env ] || { cp server/.env.example server/.env; echo "Created server/.env from the example. Edit VIGIL_PUBLIC_URL, VIGIL_SECRET_KEY and VIGIL_DEV_LOGIN_PASSCODE, then run again."; exit 1; }

URL="$(grep -E '^VIGIL_PUBLIC_URL=' server/.env | tail -1 | cut -d= -f2- | tr -d '"' )"
case "$URL" in
  https://*) ;;
  *) echo "Set VIGIL_PUBLIC_URL in server/.env to your https ngrok domain, e.g. https://my-vigil.ngrok-free.app"; exit 1 ;;
esac
if grep -qE '^VIGIL_DEV_LOGIN=1' server/.env && ! grep -qE '^VIGIL_DEV_LOGIN_PASSCODE=.+' server/.env; then
  echo "Demo sign-in is on but VIGIL_DEV_LOGIN_PASSCODE is empty. Set a passcode (or VIGIL_DEV_LOGIN=0) before going public."; exit 1
fi

echo "==> Installing server dependencies"
[ -d server/.venv ] || python3 -m venv server/.venv
server/.venv/bin/pip install -q -r server/requirements.txt

echo "==> Building the website"
(cd web && npm ci --no-audit --no-fund && npm run build)

echo "==> Starting the API on :8000"
(cd server && VIGIL_COOKIE_SECURE=1 .venv/bin/uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --proxy-headers) &
API_PID=$!
trap 'kill $API_PID 2>/dev/null || true' EXIT INT TERM
sleep 3

echo "==> Opening the tunnel: $URL"
ngrok http --url="$URL" 8000

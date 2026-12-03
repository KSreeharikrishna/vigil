#!/usr/bin/env bash
# Run Vigil on this computer in demo mode: open http://localhost:8000 when it says "Uvicorn running".
# Needs Python 3.11+ and Node 20+.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f server/.env ] || cp server/.env.example server/.env
echo "==> Installing server dependencies (first run takes a few minutes)"
[ -d server/.venv ] || python3 -m venv server/.venv
server/.venv/bin/pip install -q -r server/requirements.txt
echo "==> Building the website"
(cd web && npm install --no-audit --no-fund && npm run build)
echo "==> Starting Vigil at http://localhost:8000  (Ctrl+C to stop)"
cd server && VIGIL_PUBLIC_URL=http://localhost:8000 .venv/bin/uvicorn app.main:create_app --factory --port 8000

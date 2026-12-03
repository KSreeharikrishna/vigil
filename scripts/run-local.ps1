# Run Vigil on this Windows computer in demo mode: open http://localhost:8000 when it says "Uvicorn running".
# Needs Python 3.11+ and Node 20+.   Run:  powershell -ExecutionPolicy Bypass -File scripts\run-local.ps1
$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path "server\.env")) { Copy-Item "server\.env.example" "server\.env" }
Write-Host "==> Installing server dependencies (first run takes a few minutes)"
if (-not (Test-Path "server\.venv")) { python -m venv server\.venv }
& server\.venv\Scripts\pip.exe install -q -r server\requirements.txt
Write-Host "==> Building the website"
Push-Location web; npm install --no-audit --no-fund; npm run build; Pop-Location
Write-Host "==> Starting Vigil at http://localhost:8000  (Ctrl+C to stop)"
$env:VIGIL_PUBLIC_URL = "http://localhost:8000"
Set-Location server
& .venv\Scripts\uvicorn.exe app.main:create_app --factory --port 8000

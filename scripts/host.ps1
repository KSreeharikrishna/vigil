# Host Vigil from this Windows computer through an ngrok tunnel.
#
#   1. Install Python 3.11+, Node 20+ and ngrok (winget install ngrok.ngrok).
#   2. ngrok config add-authtoken <your token>      (free account, once)
#   3. Claim your free static domain in the ngrok dashboard (Domains), e.g. my-vigil.ngrok-free.app
#   4. Put VIGIL_PUBLIC_URL=https://my-vigil.ngrok-free.app in server\.env (copy .env.example first)
#   5. powershell -ExecutionPolicy Bypass -File scripts\host.ps1
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

foreach ($cmd in "python", "npm", "ngrok") {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "Missing $cmd. Install it first (see the top of this script)." }
}
if (-not (Test-Path "server\.env")) {
  Copy-Item "server\.env.example" "server\.env"
  throw "Created server\.env from the example. Edit VIGIL_PUBLIC_URL, VIGIL_SECRET_KEY and VIGIL_DEV_LOGIN_PASSCODE, then run again."
}
$envText = Get-Content "server\.env"
$url = (($envText | Where-Object { $_ -match '^VIGIL_PUBLIC_URL=' } | Select-Object -Last 1) -replace '^VIGIL_PUBLIC_URL=', '').Trim('"')
if (-not $url.StartsWith("https://")) { throw "Set VIGIL_PUBLIC_URL in server\.env to your https ngrok domain." }
if (($envText -match '^VIGIL_DEV_LOGIN=1') -and -not ($envText -match '^VIGIL_DEV_LOGIN_PASSCODE=.+')) {
  throw "Demo sign-in is on but VIGIL_DEV_LOGIN_PASSCODE is empty. Set a passcode (or VIGIL_DEV_LOGIN=0) before going public."
}

Write-Host "==> Installing server dependencies"
if (-not (Test-Path "server\.venv")) { python -m venv server\.venv }
& server\.venv\Scripts\pip.exe install -q -r server\requirements.txt

Write-Host "==> Building the website"
Push-Location web; npm ci --no-audit --no-fund; npm run build; Pop-Location

Write-Host "==> Starting the API on :8000"
$env:VIGIL_COOKIE_SECURE = "1"
$api = Start-Process -PassThru -NoNewWindow -WorkingDirectory "$Root\server" -FilePath "$Root\server\.venv\Scripts\uvicorn.exe" `
  -ArgumentList "app.main:create_app", "--factory", "--host", "127.0.0.1", "--port", "8000", "--proxy-headers"
try {
  Start-Sleep -Seconds 3
  Write-Host "==> Opening the tunnel: $url"
  ngrok http --url=$url 8000
} finally {
  Stop-Process -Id $api.Id -ErrorAction SilentlyContinue
}

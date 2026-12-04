# Hosting Vigil

## Option A: from your own computer with ngrok (free, good for demos)

The site, API and camera page run on your computer, and ngrok gives them a fixed public https address. It stays up while the computer is on and the script is running.

1. Install **Python 3.11+**, **Node 20+** and **ngrok** (`brew install ngrok` / `winget install ngrok.ngrok` / [ngrok.com/download](https://ngrok.com/download)).
2. Create a free ngrok account and run `ngrok config add-authtoken <token from the dashboard>`.
3. In the ngrok dashboard, open **Domains** and claim your free static domain, for example `my-vigil.ngrok-free.app`. It never changes, so Google sign-in and the app can rely on it.
4. Copy `server/.env.example` to `server/.env` and set:
   ```
   VIGIL_PUBLIC_URL=https://my-vigil.ngrok-free.app
   VIGIL_SECRET_KEY=<python -c "import secrets; print(secrets.token_urlsafe(48))">
   VIGIL_COOKIE_SECURE=1
   VIGIL_DEV_LOGIN_PASSCODE=<something only you know>   # until Google sign-in is set up
   VIGIL_CORS_ORIGINS=
   ```
5. Run `./scripts/host.sh` (macOS/Linux) or `powershell -ExecutionPolicy Bypass -File scripts\host.ps1` (Windows).
6. Open `https://my-vigil.ngrok-free.app` on any device. Phones can now be cameras, because the address is https.

Notes:
* ngrok's free plan shows a one-time "You are about to visit…" page to each new browser. Click **Visit Site** once per device. The mobile app isn't affected.
* Add `https://my-vigil.ngrok-free.app/api/auth/google/callback` as a redirect URI on your Google OAuth client.
* Use `https://my-vigil.ngrok-free.app/api/billing/webhook` as the Stripe webhook endpoint.
* To keep it running unattended, run the script under a service manager (launchd / systemd / Task Scheduler) and stop the computer from sleeping.

## Option B: always-on server (needed for the app stores)

Store reviewers and real customers expect the server to be up all the time, so a laptop tunnel isn't enough for a published app. Any small Linux VM works, for example a $5–6/month droplet or Lightsail instance, or the free tier of Oracle Cloud:

```bash
# on the server (Ubuntu), as a normal user
sudo apt install -y python3-venv nodejs npm caddy
git clone https://github.com/KSreeharikrishna/vigil && cd vigil
cp server/.env.example server/.env    # set VIGIL_PUBLIC_URL=https://your-domain, secrets, Google, Stripe; DEV_LOGIN=0, DEMO_BILLING=0
python3 -m venv server/.venv && server/.venv/bin/pip install -r server/requirements.txt
(cd web && npm ci && npm run build)
# run the API with systemd (one process), and put Caddy in front for https:
#   /etc/caddy/Caddyfile:   your-domain.com { reverse_proxy 127.0.0.1:8000 }
```

Point your domain's DNS A record at the server. Caddy then gets the https certificate automatically. Back up `server/data/`.

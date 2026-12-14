# Vigil

Face-recognition surveillance for homes and small businesses, sold as a subscription.

* **Any device is a camera.** Phones, tablets, laptops and PC webcams become cameras by opening one web page and scanning a QR code.
* **Knows who is there.** The subscriber enrols people with a few photos. Every face on camera is named, or flagged as unknown.
* **Spaces, rooms and cameras.** Group cameras by room, and rooms by space (a house, office or site). Each person is allowed in some rooms only.
* **Movable cameras find their room.** Mark a phone or laptop camera as movable. When it is set down in another room, Vigil recognises the room from the view and moves the camera there.
* **Alerts.** An unknown face (intruder) or a known person in a room they're not allowed in raises an alert with a snapshot, live in the website and the app.
* **Entry and exit log.** Who was seen, in which room, when they arrived and when they left. Filter and export to CSV.
* **Live and recorded footage** on the website and in the mobile app.
* **Plans:** Basic (up to 20 cameras), Pro (up to 50) and Industrial (unlimited).
* **Google sign-in, Stripe subscriptions, and strict per-subscriber isolation** of cameras, faces, logs and footage.

![Landing page](docs/screenshots/landing.png)

```
vigil/
├── server/   FastAPI API: Google OAuth, Stripe, tenancy, recognition, websockets, storage, tests
├── web/      React + Vite + Tailwind: website, dashboard and the camera page (/camera)
├── mobile/   Expo (React Native) app for iOS and Android, phones and tablets
└── docs/     ARCHITECTURE.md
```

How the pieces fit together, and the privacy and security model: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Putting it online (ngrok from your computer, or an always-on server): [docs/HOSTING.md](docs/HOSTING.md). Publishing the app: [docs/APP_STORES.md](docs/APP_STORES.md).

## Run it locally (demo mode, about 5 minutes)

Requirements: Python 3.11+, Node 20+.

```bash
# 1. API server
cd server
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # demo login + demo billing on; site at :5173
uvicorn app.main:create_app --factory --port 8000
```

```bash
# 2. Website (second terminal)
cd web
npm install
npm run dev            # http://localhost:5173, proxies /api and /ws to :8000
```

Open http://localhost:5173 and use **Demo sign-in**. Pick any plan (demo billing activates it without payment). Then:

1. **Zones**: add your areas, for example *Office* and *Server room*.
2. **People**: add a person with 2 to 5 clear photos (or take them with the webcam) and choose their allowed zones.
3. **Cameras**: add a camera, choose its zone, and click **Use this device** (or scan the QR code with a phone). Press **Start camera**.
4. Walk in front of the camera. The person is named in a green box. Someone not enrolled gets a red box and an intruder alert. An enrolled person in a zone they aren't allowed in gets an amber box and a restricted-zone alert.
5. Watch **Overview**, **Live view**, **Entry & exit log**, **Alerts** and **Recordings** (one-minute segments).

To serve everything from one port instead, run `npm run build` in `web/`, set `VIGIL_PUBLIC_URL=http://localhost:8000`, and open http://localhost:8000. The API serves `web/dist`.

### Using phones as cameras

Browsers only allow camera access on **https** (or `localhost`). To use a phone on your network, expose the server over https. The simplest way is a tunnel:

```bash
cd web && npm run build                        # the API then serves the site itself
cloudflared tunnel --url http://localhost:8000 # or: ngrok http 8000
```

Set `VIGIL_PUBLIC_URL` in `server/.env` to the https URL it prints (so QR codes and sign-in redirects use it), set `VIGIL_COOKIE_SECURE=1`, restart the server, and open that URL on your devices.

### Mobile app

```bash
cd mobile
npm install
npx expo start         # scan the QR code with Expo Go (Android) or the Camera app (iOS)
```

On the sign-in screen, enter the server address (your https tunnel URL, or `http://<your-computer-ip>:8000` on the same Wi-Fi), tap **Connect**, then sign in. To pre-fill the address, set `EXPO_PUBLIC_API_URL` before `npx expo start`.

The app has Overview, Live (all cameras, with recognition boxes), Entry log, Alerts (with in-app banners as they happen), Recordings, People, and a shortcut that opens the camera page so the phone itself becomes a camera. Layouts adapt from phones to tablets.

**Free distribution:** the website installs as an app on iPhone and Android (`/get-app`), and GitHub Actions builds a shareable Android APK. Store publishing: see [docs/APP_STORES.md](docs/APP_STORES.md).

## What you need to provide for production

### 1. Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create a project, configure the **OAuth consent screen** (External, scopes `openid`, `email`, `profile`), and create an **OAuth client ID** of type **Web application**.
2. Add the authorised redirect URI **`<VIGIL_PUBLIC_URL>/api/auth/google/callback`**, for example `https://vigil.example.com/api/auth/google/callback`. Add your tunnel URL too if you use one for testing.
3. Put the values in `server/.env`:
   ```
   VIGIL_GOOGLE_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
   VIGIL_GOOGLE_CLIENT_SECRET=GOCSPX-xxxxxxxx
   ```

The mobile app uses the same web client. The server runs the OAuth flow and sends the app a one-time code through the `vigil://` link, so no separate iOS or Android client IDs are needed. While the consent screen is in *Testing*, add your Google accounts as test users.

### 2. Stripe subscriptions (test mode first)

1. In the [Stripe dashboard](https://dashboard.stripe.com/test/products), in **test mode**, create three products, each with a **recurring monthly, per-unit price** (one unit = one camera): Basic ($2 per camera, up to 20 cameras), Pro ($3 per camera, up to 50) and Industrial ($4 per camera, no cap). Vigil sets the subscription quantity to the number of cameras the subscriber chooses. Put the price IDs (`price_…`) in `VIGIL_STRIPE_PRICE_STARTER`, `VIGIL_STRIPE_PRICE_PRO` and `VIGIL_STRIPE_PRICE_BUSINESS`. The amounts shown on the site come from `server/app/billing_plans.py`, so keep the two in step.
2. Under **Developers → API keys**, copy the **secret key** (`sk_test_…`).
3. Under **Developers → Webhooks**, add the endpoint **`<VIGIL_PUBLIC_URL>/api/billing/webhook`** with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`. Copy its **signing secret** (`whsec_…`). For local testing, use `stripe listen --forward-to localhost:8000/api/billing/webhook` instead, which prints a `whsec_…`.
4. Turn on the **Customer portal** (Settings → Billing → Customer portal) so subscribers can change or cancel plans. Under *Subscriptions*, allow customers to switch plans and **update quantities**, and add the three per-camera prices. Subscribers can also change their camera count on Vigil's Subscription page, which prorates the change.
5. Put the values in `server/.env` and set `VIGIL_DEMO_BILLING=0`:
   ```
   VIGIL_STRIPE_SECRET_KEY=sk_test_...
   VIGIL_STRIPE_WEBHOOK_SECRET=whsec_...
   VIGIL_STRIPE_PRICE_STARTER=price_...
   VIGIL_STRIPE_PRICE_PRO=price_...
   VIGIL_STRIPE_PRICE_BUSINESS=price_...
   ```

Test card: `4242 4242 4242 4242`, any future date, any CVC.

### 3. Before going public

* Set `VIGIL_DEV_LOGIN=0`, `VIGIL_DEMO_BILLING=0`, `VIGIL_COOKIE_SECURE=1`, a long random `VIGIL_SECRET_KEY`, and remove `exp://` from `VIGIL_MOBILE_REDIRECT_PREFIXES`.
* Run behind https (Caddy, nginx or a managed platform) with websocket support, as **one** server process. Live video fan-out is in memory; use Redis pub/sub to scale out (see ARCHITECTURE.md).
* Back up `server/data/` (SQLite database and media), or point `VIGIL_DATABASE_URL` at Postgres.
* Face recognition is regulated in many places (for example GDPR/UK GDPR biometric data, BIPA in Illinois, India's DPDP Act). Enrol people only with their consent (the app asks for it), put up camera notices, and check local rules before recording.

## Tests

```bash
cd server && pytest -q          # API, isolation, recognition, presence, alerts, Stripe webhook
cd web && npx tsc -b            # type check
cd mobile && npx tsc --noEmit   # type check
```

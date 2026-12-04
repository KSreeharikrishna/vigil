# Architecture

```mermaid
flowchart LR
  subgraph devices["Camera devices (browser: /camera)"]
    cam["Phone / laptop / PC webcam<br/>getUserMedia"] --> det["face-api (TF.js)<br/>detect + 128-d descriptor"]
    cam --> rec["MediaRecorder<br/>1-min segments"]
  end
  det -- "WS /ws/agent<br/>JPEG frames + descriptors" --> api
  rec -- "POST /api/agent/recordings" --> api
  subgraph api["API server (FastAPI)"]
    auth["Google OAuth<br/>session JWT"]
    bill["Stripe Checkout<br/>+ webhooks"]
    recog["Recognizer<br/>match · zone rules · presence"]
    hub["Hub<br/>live fan-out per account"]
    db[("SQLite / Postgres")]
    media[("media/&lt;owner&gt;/...")]
  end
  api -- "WS /ws/live/:id · /ws/events" --> web["Website / dashboard<br/>React"]
  api -- "same API, Bearer token" --> app["Mobile app<br/>Expo"]
```

## Data flow for one frame

1. The camera page draws the video to a 640px-wide canvas about 4 times a second and sends it as a JPEG over the agent websocket. The server keeps the latest frame per camera and fans it out to that account's viewers.
2. About every 0.7 s, the page runs face detection on the same canvas and sends `{faces: [{box, descriptor}], frame: [w, h]}`. Only numbers leave the device for recognition. No face images are sent for matching.
3. The server matches each descriptor against that subscriber's enrolled faces (Euclidean distance ≤ `VIGIL_MATCH_THRESHOLD`, default 0.5):
   * **Known and allowed** in the camera's zone: a visit opens, logged as authorised.
   * **Known but not allowed** in this zone: a visit opens as not authorised, and a `zone_violation` alert is raised with a snapshot.
   * **Unknown**: the face is tracked by its own descriptor, so one stranger is one visit. After `VIGIL_UNKNOWN_CONFIRM_HITS` sightings, a visit opens and an `intruder` alert is raised, unless the zone has unknown alerts turned off.
4. A visit's exit time is the last time the face was seen. It is closed once nobody has seen it for `VIGIL_EXIT_AFTER_SECONDS`. Presence is tracked per zone, so two cameras on one zone produce one visit.
5. The result goes back to the camera page and the live viewers (boxes and names), and events (`visit_started`, `visit_ended`, `alert`, `camera_status`) go to the account's event socket. The website shows toasts and browser notifications, and the app shows banners with haptics.

## Spaces, rooms and movable cameras

* A **space** (house, office, site) holds **rooms**. In the code and API a room is a `Zone`, so access rules (`person_zones`), visits and alerts are all per room. Each camera watches one room.
* Every 3 s the server takes the latest frame of each online camera and makes a **scene fingerprint** (`server/app/scene.py`): a soft-binned hue/saturation histogram, an exposure-normalised brightness histogram, a 4×3 grid of mean chromaticity and 2×2 edge-orientation histograms. About 120 numbers, no image is kept.
* Cameras placed in a room teach the system what it looks like: their fingerprints are stored as `RoomPrint`s (a few per camera, refreshed every 10 minutes when the view changes, e.g. with daylight). Setting a camera's room by hand, or pressing "Still here", learns the current view straight away.
* A **movable** camera is compared with every room of the same account (`server/app/placement.py`). When its view is steady (consecutive samples alike) and has matched one other room clearly (score ≥ 0.62 and 0.06 ahead of the next room) for 4 samples in a row, about 12 s, it is moved there and a `camera_moved` notice is sent. If the phone reports being picked up (accelerometer), 2 samples are enough. Samples with faces in view are skipped so people walking past don't count.
* If the view matches no room, the camera keeps its room, is marked "Room unclear" and a `camera_lost` notice asks the subscriber to choose the room, which then teaches the new place. Fixed cameras are never moved automatically.
* Limits: rooms that look alike (same paint, same furniture) can't be told apart, and the camera then stays where it is. Fingerprints only use one account's rooms, so another subscriber's identical-looking room never affects your cameras.

## Tenancy and isolation

* Every tenant-owned table has `owner_id`. Every lookup by id goes through `tenancy.owned()`, which returns 404 for another account's rows, so ids can't even be probed.
* Lists always filter by `owner_id`. Zone ids sent by a client (camera zone, person zones) are checked with `owned()`.
* Live frames, overlays and events are keyed by `(owner_id, camera_id)` in the hub. Viewer sockets check camera ownership before joining.
* Camera devices authenticate with a per-camera token (only its SHA-256 is stored). Pairing codes are single-use, expire after 15 minutes, and re-pairing revokes the previous device.
* Media is stored under `media/<owner_id>/` and only served through short-lived HMAC-signed URLs bound to owner and path, with path-traversal checks. That's how `<img>` and `<video>` work on web and mobile without cookies.
* `server/tests/test_api.py` covers cross-account access for REST, live sockets, media and recordings.

## Auth

* **Website**: `/api/auth/google/start` → Google → `/api/auth/google/callback`. Google's code is exchanged server-side, the ID token is verified (audience, signature, nonce, verified email), and an HttpOnly SameSite=Lax session cookie is set. State is a signed JWT bound to a nonce cookie.
* **Mobile**: the same flow in an in-app auth session with `app_redirect=vigil://auth`. The callback redirects to the app with a one-time code (2-minute expiry). The app swaps it for a bearer token at `/api/auth/exchange` and keeps it in SecureStore.
* REST accepts the cookie or `Authorization: Bearer`. Websockets also accept `?token=`, because browsers can't set headers on websockets.

## Billing

Plans are in `server/app/billing_plans.py` (camera, people and retention limits). Checkout and the Customer Portal are Stripe-hosted. Webhooks (signature-verified and idempotent by event id) set `plan`, `subscription_status` and `current_period_end`. Surveillance endpoints and camera connections require an active subscription. Recordings older than the plan's retention are deleted hourly.

## Scaling notes

The MVP runs as one process with SQLite. To grow:

* Swap `hub.py` for Redis pub/sub and run several workers. Move presence state in `recognition.py` to Redis as well.
* Use Postgres (`VIGIL_DATABASE_URL`) and S3-compatible storage for media (`storage.py` is the only module that touches files).
* Consider WebRTC (for example LiveKit) for higher-frame-rate live video. JPEG over websockets keeps the MVP simple and works everywhere.
* For dedicated IP cameras (RTSP), add a small edge process that pulls RTSP, runs the same detector, and speaks the `/ws/agent` protocol.

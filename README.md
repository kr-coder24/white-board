# Whiteboard

Whiteboard is a collaborative canvas for sketching, diagramming, and running workshops. Work together with live cursors and drawing previews, organize ideas with sticky notes and votes, or create a room with saved chat and voice. The board assistant can use a prompt, PDF, image, or public link to draft content you can place on the canvas.

[What you can do](#what-you-can-do) · [Run locally](#run-locally) · [Architecture](#architecture) · [Configuration](#configuration) · [Deploy](#deploy) · [Test](#test)

## What you can do

| Area | Capabilities |
| --- | --- |
| Canvas | Infinite workspace with pen, shapes, arrows, text, sticky notes, images, templates, undo and redo, and automatic shape recognition. Choose a light or dark canvas and adjust the grid. |
| Live collaboration | See cursors and pen strokes, follow a presenter, vote on sticky notes, and send emoji reactions. Saved edits can replay after a reconnect. |
| Sharing | Create separate **View** and **Edit** links. Both require sign-in. Owners can revoke them independently. Older links open in view-only mode. |
| Rooms | Create a canvas with persistent text chat, a shared AI thread, and opt-in voice. Viewers can chat, react, and join voice. Editors can also ask the shared AI. |
| Board assistant | Ask questions, summarize public links, ground a draft in an attachment, generate an editable flowchart, or create a visual and insert it on the board. |
| Export and import | Export PNG, SVG, or portable JSON. Import a JSON file as a new board. |

The homepage includes a sample board. Visitors can switch between Sketch, Plan, and Meet, then move, edit, add, or reset notes before signing in.

## Run locally

Use Node.js **22.13 or later**, npm, and MongoDB. Docker Compose is optional. A single app instance works with standalone MongoDB and can run without Redis, object storage, or third-party keys.

From the repository root, start MongoDB if you do not already have a local instance.

```sh
docker compose up -d mongo
```

Copy [server/.env.example](server/.env.example) to `server/.env`. Its defaults point to MongoDB on `127.0.0.1:27017`, the API on port `5000`, and the frontend on `localhost:5173`.

**Terminal 1**

```sh
cd server
npm ci
npm run dev
```

**Terminal 2**

```sh
cd client
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). Vite proxies `/api` and `/socket.io` to the backend. Create a local account from **Sign in**, then choose **New Board** or **New Room** in **My boards**. To test collaboration, open the share link in a separate browser profile and sign in with another account.

## Architecture

```mermaid
flowchart LR
    Browser["React editor and Canvas"] -->|"HTTP and Socket.IO"| Gateway["Node.js and Express gateway"]
    Browser -->|"Pending edits"| Offline["IndexedDB"]
    Gateway -->|"Boards, accounts, sessions and edits"| Mongo["MongoDB"]
    Gateway -->|"Live events across gateways"| Redis["Redis"]
    Gateway -->|"Board images"| Bucket["Private S3-compatible bucket"]
    Gateway -->|"AI prompts and context"| Groq["Groq"]
    Browser <-->|"WebRTC audio, optionally via TURN"| Peer["Room participants"]
```

- **Client** uses React, Vite, Zustand, and Canvas. It renders live previews separately from committed artwork and selects visible elements before drawing or loading images.
- **Saved edits** in distributed mode commit the board revision and event together in MongoDB. Reconnecting clients replay up to 100 missed edits within a 1 MiB payload budget, or load a fresh snapshot. Snapshots stream in acknowledged chunks of up to 96 elements or about 384 KiB, with an exception for a larger single element. The event log expires after seven days.
- **Live events** use Socket.IO. With Redis, gateways share cursors, previews, presence, chat, reactions, and voice signaling. Boards with at least 12 connected tabs batch cursor and stroke previews every 80 ms per gateway.
- **Offline recovery** stores pending edits in IndexedDB on the current browser origin. The same account must reopen the board through the same access path and still have edit rights. Drafts older than seven days are discarded on recovery.
- **Accounts and access** use HTTP-only session cookies. The server checks board permissions for both API requests and socket operations. Images are served through the authenticated board API.
- **Voice** uses audio-only WebRTC with a six-person limit per room across gateways. The app sends signaling through Socket.IO, while microphone audio travels between browsers or through a configured TURN relay.

### Project layout

| Path | Contents |
| --- | --- |
| [client/src/](client/src/) | Homepage, dashboard, canvas editor, room UI, and board assistant |
| [server/app.js](server/app.js), [server/server.js](server/server.js) | HTTP and Socket.IO setup, configuration, startup, and health checks |
| [server/routes/](server/routes/), [server/sockets/](server/sockets/) | Authentication, sharing, boards, rooms, AI requests, and live collaboration |
| [server/models/](server/models/), [server/services/](server/services/) | MongoDB models, revision sync, private images, sessions, and provider integrations |
| [server/test-integration/](server/test-integration/), [server/test-load/](server/test-load/) | HTTP and socket integration tests and a two-gateway load harness |
| [Dockerfile](Dockerfile), [render.yaml](render.yaml) | Production container and single-service Render deployment |

## Configuration

Use [server/.env.example](server/.env.example) as the local template. Store deployment secrets in the host's environment settings.

| Feature | Server settings |
| --- | --- |
| App and database | `MONGODB_URL` is required. Use `CLIENT_URL` for the public HTTPS origin of a self-hosted deployment. Render can supply its own external URL. `PORT` defaults to `5000`. |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `JWT_SECRET`. `GOOGLE_CALLBACK_URL` can override the default callback. |
| Email verification | `RESEND_API_KEY` and `AUTH_EMAIL_FROM` from a verified sender. New users verify their address with an eight-digit code when email delivery is configured. |
| AI assistant and shared room AI | `GROQ_API_KEY`. Use `GROQ_TEXT_MODEL` and `GROQ_VISION_MODEL` to override the models. The app shares the `GROQ_USER_DAILY_LIMIT` and `GROQ_APP_DAILY_LIMIT` quotas across gateways. |
| Optional image generation | `CLOUDFLARE_AI_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN` enable FLUX for text-only image prompts. The default mode renders illustrations from a Groq-generated composition. |
| Image storage | `BOARD_ASSET_BUCKET`, `BOARD_ASSET_REGION`, and credentials scoped to the bucket. Set `BOARD_ASSET_ENDPOINT` for an S3-compatible provider. Local storage uses `BOARD_ASSET_DIR` when set. |
| Multiple gateways | `DISTRIBUTED_BOARD_SYNC=true`, a MongoDB replica set, and `REDIS_URL` shared by every gateway. Use load-balancer affinity for Socket.IO HTTP polling. |
| Voice relay | Voice works on HTTPS and localhost. Set `TURN_URLS` and `TURN_SHARED_SECRET` for a TURN server that accepts time-limited HMAC credentials. `STUN_URLS` is optional. |

### Sign-in and provider setup

- **Local development** supports email and password accounts. A public deployment can onboard new users with Google, or with verified email when Resend is configured. Existing password accounts can still sign in.
- **Google** requires an OAuth Web application client with the exact `/api/auth/google/callback` URL registered for each origin. Add your Google accounts as test users if the OAuth app is in Testing. An existing password user can choose **Connect Google** in **My boards** to link the same verified email address. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)
- **Older localhost OAuth setup** can keep `http://localhost:5000/api/auth/google/callback` by setting `GOOGLE_CALLBACK_URL` to that value, running with `NODE_ENV=development`, and opening the frontend on `localhost`. The browser shares the session cookie across ports on the same hostname.

### Feature limits and data handling

| Feature | Limit or behavior |
| --- | --- |
| Board images | Up to 2 MB per PNG, JPEG, WebP, GIF, or AVIF image. Browsers fetch the bytes through the authorized board API. |
| Portable JSON | Up to 1,000 elements in a file under 10 MB. Exports include artwork and image bytes. Sharing permissions and individual vote identities are excluded. |
| Board assistant | Attachments up to 12 MB and PDFs up to 30 pages. The browser extracts text and can supply up to two scanned pages as images. The assistant can read up to two public HTTPS links per request. |
| AI context | Relevant excerpts and prepared images go to Groq. **Use board text** includes recent board text and sticky notes. Board assistant attachments and chat stay in the active browser session. Inserted elements become shared board content. |
| Room chat and voice | History loads 40 messages at a time. Shared AI uses up to eight recent messages for context. Six participants can join voice. The whiteboard server does not record audio. |
| Default AI budget | Five requests daily per account and 100 daily across the app, subject to the configured provider's own quota. |

## Deploy

### Render

The [Render Blueprint](render.yaml) runs the built React frontend, the Express API, and WebSockets behind one HTTPS origin. Its default is a single **Free** web service.

1. Connect the GitHub repository to Render and choose `main` when creating the Blueprint. Enter `MONGODB_URL` for a separate production database. If you use Atlas, add the Render service's outbound IP ranges to the Atlas access list. [Render and MongoDB Atlas](https://render.com/docs/connect-to-mongodb-atlas)
2. Once Render assigns an address, register its `/api/auth/google/callback` URL with Google. Add the Google client ID and secret in Render, or configure Resend for public email registration. The Blueprint generates the signing secret.
3. Configure a private bucket before relying on uploaded images. Render Free has an ephemeral filesystem. For Cloudflare R2, set `BOARD_ASSET_BUCKET`, `BOARD_ASSET_ENDPOINT`, `BOARD_ASSET_REGION=auto`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`. Scope access to the app's bucket. [Render Free limits](https://render.com/docs/free) · [Cloudflare R2 setup](https://developers.cloudflare.com/r2/get-started/s3/)
4. Add a Groq key for AI and TURN settings if participants need a relay. Verify `/api/health`, then test sign-in, saving a board, uploading an image, and collaboration across two browsers.

Pushes to the connected branch can redeploy the app automatically. Render Free sleeps after inactivity. MongoDB, storage, AI, and email providers have their own quotas and billing.

### Docker and upgrades

Build the container from the repository root with `docker build -t whiteboard .`. Supply `MONGODB_URL` and an HTTPS `CLIENT_URL`. Route HTTPS and WebSocket upgrades through your reverse proxy. Configure `TRUST_PROXY` to match the proxy topology. The container listens on port `5000` by default. Use `/api/live` for liveness and `/api/health` for readiness.

For one self-hosted container using local image storage, mount a persistent volume at `/var/lib/whiteboard/assets`. When switching to a bucket, copy existing `boards/` objects to the same keys before switching. Run `npm run assets:migrate` from `server/` to backfill supported legacy inline images. The command writes each object before updating its database reference and can be restarted.

Use the same MongoDB database and bucket across routine releases. Before switching from one writer to multiple gateways, back up and test a restore, stop the old writers, and update all gateways and the browser bundle together. Legacy embedded strokes are migrated on first load. Users with old browser-stored sessions sign in again after upgrade.

## Test

Run these commands from the repository root.

```sh
npm --prefix client test
npm --prefix client run build
npm --prefix server test -- --runInBand
```

For `npm --prefix server run test:integration`, set `MONGODB_TEST_URL` to a disposable **loopback** MongoDB instance. Set `MONGODB_REPL_TEST_URL` to a loopback replica set to include the two-gateway tests, and set `REDIS_TEST_URL` to a loopback Redis address for cross-gateway preview and room delivery coverage. The suites create and drop randomly named test databases.

The [GitHub Actions workflow](.github/workflows/checks.yml) runs the build, unit and integration tests, and production dependency audits. Set `MONGODB_REPL_TEST_URL` and run the [load harness](server/test-load/collaboration.js) with `npm --prefix server run test:load`. It measures board joins, saves, and peer delivery. Set `LOAD_REDIS_URL` for cross-gateway traffic. To stress one board, set `LOAD_BOARDS=1`, `LOAD_CLIENTS_PER_BOARD=16`, `LOAD_EDITORS_PER_BOARD=8`, `LOAD_INITIAL_STROKES=1000`, and `LOAD_CURSOR_HZ=30`. Set `LOAD_LEGACY_PREVIEWS=true` to compare unbatched previews.

# Collaborative Whiteboard

An infinite canvas for sketching, diagramming, and workshops. The editor includes live cursors, presenter following, pen and shape tools, text, sticky notes with voting, board templates, images, undo and redo, and PNG, SVG, and JSON export. Owners can issue separate view and edit links, and both require sign-in. Each link can be revoked independently. Existing links generated before permissions were tied to each link open in view-only mode.

## Run locally

Use Node.js 22.13 or newer and a running MongoDB instance. Copy `server/.env.example` to `server/.env` and set `MONGODB_URL`.

Install and start the server from `server/`.

```text
npm ci
npm run dev
```

Install and start the editor from `client/` in a second terminal.

```text
npm ci
npm run dev
```

Open `http://localhost:5173`. The Vite proxy forwards API and Socket.IO requests to port 5000. If Google sign-in is enabled, register the exact `GOOGLE_CALLBACK_URL` with Google and set a random `JWT_SECRET` for signing the OAuth transaction cookie. Google sign-in uses the provider account ID. Existing password accounts keep their original sign-in method.

## Verify changes

Run `npm test` and `npm run build` from `client/`. Run `npm test -- --runInBand` from `server/`. Set `MONGODB_TEST_URL` to a disposable local MongoDB instance and run `npm run test:integration` for the real HTTP and Socket.IO suite. The suite creates and drops a randomly named test database. Run `npm audit --omit=dev` from both directories to check production dependencies.

Set `MONGODB_REPL_TEST_URL` to a disposable loopback MongoDB replica set to include the independent two-process collaboration test. It exercises concurrent writes, chunked snapshots during live edits, operation retries, restart recovery, and permission revocation. Set `REDIS_TEST_URL` to a loopback Redis address to verify preview batching across both processes.

Run `npm run test:load` from `server/` with the same replica set URI for a local collaboration baseline. It starts two temporary gateways, creates its own test database, and reports first-chunk, board-join, save and peer-delivery latency, plus live preview packet counts. Set `LOAD_REDIS_URL` to a loopback Redis address to include cross-gateway cursor traffic. For one busy board, set `LOAD_BOARDS=1`, `LOAD_CLIENTS_PER_BOARD=16`, `LOAD_EDITORS_PER_BOARD=8`, `LOAD_INITIAL_STROKES=1000`, and `LOAD_CURSOR_HZ=30`. Run with `LOAD_LEGACY_PREVIEWS=true` to compare unbatched traffic.

## Deploy

Build the image with `docker build -t whiteboard .`. Run one app instance and supply `MONGODB_URL`, `CLIENT_URL` with its public HTTPS origin, and the Google variables if needed. The container serves the built editor, API, and sockets on port 5000. Configure the reverse proxy to forward WebSocket upgrades and restrict direct access to the app port. Configure `TRUST_PROXY` to match the proxy network if client IPs are forwarded.

Use `/api/live` for liveness and `/api/health` for readiness. Set MongoDB backups and verify restoration before a public rollout. Existing embedded strokes are migrated the first time each board is loaded. The migration leaves the old embedded records in place for recovery, and new edits use the separate stroke collection. Test the upgrade with a restored database copy before rolling it out. Existing browser-stored sessions are retired, so users sign in again after the upgrade.

The default setup uses one app instance and supports standalone MongoDB. For multiple instances, configure the same MongoDB replica set and `DISTRIBUTED_BOARD_SYNC=true` on every instance. Stop the single-instance writers before switching modes, and deploy the matching browser bundle at the same time. Set `REDIS_URL` on every instance to share live cursors, previews, presence, and presenter updates. Use load-balancer affinity for Socket.IO's HTTP polling transport.

In distributed mode, a transaction saves each committed edit with a board revision and an event. Each app streams these committed events from MongoDB to its connected browsers. A reconnect can replay up to 100 missed edits and 1 MiB of event payloads. Gaps, permission changes, and older history use a fresh snapshot. The editor pages through fresh snapshots using a MongoDB cursor and receives one acknowledged chunk at a time. Chunked reads use up to 96 elements or about 384 KiB per chunk, with an exception for a single larger element. The editor draws as batches arrive and applies concurrent edits before enabling editing. Each gateway can reuse small snapshots briefly for concurrent joins at the same revision. MongoDB expires event records after seven days.

Rooms with at least 12 connected tabs on the current editor batch live cursor and stroke moves every 80 ms per gateway. A batch carries each sender's latest cursor position and a limited set of pen preview points. Stroke starts, cancellations, and saved edits keep their usual delivery.

Pending edits are kept in IndexedDB on the current browser origin and recovered when the same account reopens the board through the same access path. Replaying changes requires current write permission. Drafts older than seven days are discarded on recovery. Local storage quotas and browser settings can affect recovery. The live preview uses a separate canvas layer, and the committed layer selects visible board elements before drawing or loading images.

JSON import creates a separate board and accepts up to 1,000 elements in a file under 10 MB. A portable JSON file includes the artwork and image data. It excludes access permissions and workshop vote identities. New images may be up to 2 MB and must be PNG, JPEG, WebP, GIF, or AVIF.

## Image storage

Use a private S3 or S3-compatible bucket for multiple gateways. Set `BOARD_ASSET_BUCKET` and `BOARD_ASSET_REGION` on every gateway. For an S3-compatible endpoint, also set `BOARD_ASSET_ENDPOINT`. Give the server's AWS credentials permission to put and get objects under `boards/`. Browsers fetch image bytes through the authenticated board API. Both owning and shared sessions use current board permissions, and JSON and SVG exports embed the image bytes.

Without a bucket the server stores image objects in `server/.board-assets` or the directory set by `BOARD_ASSET_DIR`. For a single Docker instance, mount a persistent volume at `/var/lib/whiteboard/assets`. If switching from a local directory to a bucket, first copy the `boards/` objects to the same keys in the bucket.

Existing inline images continue to render. After configuring storage, run `npm run assets:migrate` from `server/` to backfill them. The command writes each object before updating its reference and can be restarted. Unrecognized legacy images are kept inline. Existing event records expire on their normal schedule. Dashboard thumbnails are stored separately from board artwork.

## Board assistant

Set `GROQ_API_KEY` in the backend environment or `server/.env` and restart the backend. Board editors can open **Board assistant** from the tool rail. **Chat** answers questions and summarizes public links or attachments. Responses can be copied or added to the canvas as editable text. **Flowchart** drafts editable board shapes, and **Image** creates a visual preview that can be inserted as a board image. Undo groups diagram insertion into one action.

Attachments are limited to 12 MB and PDFs to 30 pages. The browser extracts PDF text and prepares up to two low-text pages as images for scanned documents. The backend selects relevant excerpts and sends those and any prepared images to Groq. The assistant reads up to two public HTTPS links per request without browser credentials. For private or JavaScript-only pages, paste the relevant conversation into chat. Enabling **Use board text** includes recent text and sticky notes in the request. The attachment and chat are kept in the active browser session. Only the elements you insert become part of the shared board.

The defaults are `openai/gpt-oss-20b` for text and `qwen/qwen3.8-27b` for analyzing uploaded images. Both models need JSON Schema support. `GROQ_TEXT_MODEL` and `GROQ_VISION_MODEL` can override these choices. By default, image requests produce flat illustrations rendered from a Groq-generated composition. Set `CLOUDFLARE_AI_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN` to enable FLUX for text-only image requests. The default daily budget is five requests per account and 100 for the app, shared across gateways via MongoDB. Adjust `GROQ_USER_DAILY_LIMIT` and `GROQ_APP_DAILY_LIMIT` to fit your API quotas.

## Collaboration rooms

Create a **New Room** from My boards and invite people using its share link. A room includes a canvas, a persistent message thread and opt-in voice. Signed-in participants with room access can send messages, react and join voice. Editors can also ask the shared AI. Its responses are visible to the room and use up to eight recent messages for context. View links keep the canvas read-only.

Message history is stored in MongoDB and fetched in pages of 40. Gateways use the existing Redis adapter for live messages, aggregated reactions, and voice signaling when distributed. The room message limit is shared across gateways through Redis, with a per-gateway limit during Redis outages. Voice uses audio-only WebRTC and allows up to six concurrent participants in each room. Seats are shared across gateways and expire when an instance stops renewing them. Microphone audio travels between browsers or through a configured TURN relay. The whiteboard server does not record it.

Voice requires HTTPS in deployment. Localhost works for testing. Configure `TURN_URLS` and `TURN_SHARED_SECRET` for a TURN server that accepts time-limited HMAC credentials so people on restrictive networks can connect. Set `STUN_URLS` to customize discovery servers. For substantially larger calls, plan an SFU instead of increasing the mesh limit.

## Sign-in and email verification

Local development supports email and password accounts. If `RESEND_API_KEY` and `AUTH_EMAIL_FROM` are configured, new email accounts must enter an eight-digit code delivered to that address. Hosted instances use Google for new accounts until a sending address is configured. Existing password accounts can still sign in.

Create a Google OAuth **Web application** client. Add the exact callback URL for each origin you will test, such as `http://localhost:5173/api/auth/google/callback` and `https://YOUR-SERVICE.onrender.com/api/auth/google/callback`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the server environment. Generate a random `JWT_SECRET` if the host has not generated one. Google OAuth apps in Testing also need the Google accounts added to the test users list. Existing Whiteboard accounts can sign in with their password and use **Connect Google** in My boards with the same verified email address.

If your Google client already uses `http://localhost:5000/api/auth/google/callback`, set that value as `GOOGLE_CALLBACK_URL` and open the local frontend using `localhost`. The frontend and API can share their login cookie across ports on the same hostname.

## Deploy on Render

This repo includes a [Render Blueprint](render.yaml) that runs the React build, API, and WebSocket gateway in one Docker service. Connect your GitHub repo in Render and deploy a branch containing this Blueprint. The service automatically uses its Render HTTPS address unless you set `CLIENT_URL` to a custom public origin.

1. Create a MongoDB Atlas database user with read/write access to the app database. Add the Render service's outbound IP ranges to the Atlas project network access list and enter the database URI as `MONGODB_URL` in Render. Use a separate database for production.
2. Add the Google redirect URI after Render assigns the hostname. Set the Google client ID and secret in Render. Add the Resend credentials and a verified sender if email/password registration should be public.
3. Configure a private S3-compatible bucket for uploaded images. On the free Render service, disk writes are temporary. For Cloudflare R2, set `BOARD_ASSET_BUCKET`, `BOARD_ASSET_ENDPOINT`, `BOARD_ASSET_REGION=auto`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` in Render. Keep the bucket private and grant the server only the required object access.
4. Set the existing Groq configuration if you want AI features. Start with one gateway. Set `DISTRIBUTED_BOARD_SYNC=true` and configure `REDIS_URL` before adding more gateways.

Check `/api/health` after deployment and test Google login, board saves, and two-browser collaboration through the public URL. Commits to the connected branch can automatically redeploy the application. Keep the same MongoDB and bucket settings across releases so saved boards and images carry forward.

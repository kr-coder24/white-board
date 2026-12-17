# Sketchit

Sketchit is a shared canvas for brainstorming, mapping workflows, and running workshops. Draw together in real time, turn a document into an editable flowchart, or move the discussion into a room with chat and voice.

**[Open Sketchit](https://sketchit-board.onrender.com/)**

[Features](#features) · [Local development](#local-development) · [Architecture](#architecture) · [Tests](#tests)

Try the interactive canvas on the homepage. Switch between Sketch, Plan, and Meet, then move or edit a sticky note without creating an account.

## Features

| Area | What you can do |
| --- | --- |
| **Canvas** | Draw freehand or use shapes, arrows, text, images, and sticky notes. Start with a template, turn on sketch recognition, and choose light or dark paper with a grid. |
| **Collaboration** | See live cursors and drawing previews, follow a presenter, vote on sticky notes, and send reactions. Pending edits can recover after a reconnect. |
| **Sharing** | Invite signed-in collaborators with separate **View** and **Edit** links. Owners can revoke each link independently. |
| **Rooms** | Work on a shared canvas with saved text chat and up to six people in a WebRTC voice call. Editors can ask the room's shared AI. |
| **Board assistant** | Use a prompt, PDF, image, or public link as context. Add a summary, an editable flowchart, or a generated visual to the canvas. |
| **Portability** | Export PNG, SVG, or JSON. Import a JSON export to create a new board. |

## Local development

**Requirements** — Node.js 22.13+, npm, and MongoDB. Docker Compose can start MongoDB for you. Redis and external API keys are optional for a single local instance.

From the repository root, start MongoDB if you need it and create the server environment file. On Windows PowerShell, use `Copy-Item server/.env.example server/.env` for the copy step.

```sh
docker compose up -d mongo
cp server/.env.example server/.env
```

| API terminal | Web terminal |
| --- | --- |
| `cd server` | `cd client` |
| `npm ci` | `npm ci` |
| `npm run dev` | `npm run dev` |

Open [localhost:5173](http://localhost:5173). Vite sends API and Socket.IO traffic to port `5000`. Create a local email and password account, then open **New Board** or **New Room**. Use a second browser profile to test a share link with a different account.

### Optional integrations

| Integration | Server settings |
| --- | --- |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `JWT_SECRET`. The default callback is `/api/auth/google/callback` on the app's public origin. |
| Verified email registration | `FIREBASE_PROJECT_ID` and `FIREBASE_API_KEY` with Firebase Email/Password enabled. New users verify through an email link. Without Firebase, `RESEND_API_KEY` and `AUTH_EMAIL_FROM` enable code verification. |
| AI and image generation | `GROQ_API_KEY` for the assistant and room AI. `CLOUDFLARE_AI_ACCOUNT_ID` and `CLOUDFLARE_AI_API_TOKEN` optionally enable FLUX image generation. |
| Private image storage | `BOARD_ASSET_BUCKET`, `BOARD_ASSET_REGION`, and S3 credentials. Use `BOARD_ASSET_ENDPOINT` with an S3-compatible provider. |
| Multi-gateway collaboration | `DISTRIBUTED_BOARD_SYNC=true`, a MongoDB replica set, and `REDIS_URL` |
| Voice relay | `TURN_URLS` and `TURN_SHARED_SECRET` for users who need relayed audio |

See the [server environment template](server/.env.example) for defaults and overrides.

## Architecture

```mermaid
flowchart LR
    Client["React canvas"] <-->|"HTTP and Socket.IO"| Server["Express gateway"]
    Client -->|"Pending edits"| Local["IndexedDB"]
    Server -->|"Boards, revisions, sessions, chat"| DB["MongoDB"]
    Server -.->|"Live events across gateways"| Redis["Redis"]
    Server -.->|"Private board images"| Storage["S3-compatible storage"]
    Server -.->|"Prompts and context"| AI["Groq"]
    Client <-->|"WebRTC audio"| Peers["Room participants"]
```

- **Distributed board sync** uses revisioned edits and chunked snapshots. A reconnect can replay recent edits, and clients can recover pending changes from IndexedDB.
- **Live traffic** is separate from saved edits. Socket.IO carries previews and presence, and crowded boards batch cursor and pen updates.
- **Access control** uses HTTP-only session cookies. The server checks board permissions on API requests, Socket.IO events, and image reads.
- **Privacy and limits** — Board assistant attachments are processed in the browser, and relevant excerpts or images can be sent to Groq. Files are limited to 12 MB, PDFs to 30 pages, and board images to 2 MB. Audio travels between browsers or through TURN.

Source entry points are [client/src](client/src/), [server/routes](server/routes/), [server/sockets](server/sockets/), and [server/services](server/services/).

## Tests

```sh
npm --prefix client test
npm --prefix client run build
npm --prefix server test -- --runInBand
npm --prefix server run test:integration
```

Set `MONGODB_TEST_URL` to a disposable local MongoDB instance for integration tests. Set `MONGODB_REPL_TEST_URL` and `REDIS_TEST_URL` to include cross-gateway coverage. The suite creates and drops its own test databases. The [CI workflow](.github/workflows/checks.yml) runs the build and checks, and the [load harness](server/test-load/collaboration.js) measures join, save, and peer-delivery latency.

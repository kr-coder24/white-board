require("dotenv").config({ quiet: true });
if (!process.env.CLIENT_URL && process.env.RENDER_EXTERNAL_URL) process.env.CLIENT_URL = process.env.RENDER_EXTERNAL_URL;
const path = require("node:path");
const mongoose = require("mongoose");
const connectDB = require("./config/db");
const { createApplication } = require("./app");
const Board = require("./models/Board");
const Stroke = require("./models/Stroke");
const Session = require("./models/Session");
const User = require("./models/User");
const BoardEvent = require("./models/BoardEvent");
const FlowchartUsage = require("./models/FlowchartUsage");
const RoomMessage = require("./models/RoomMessage");
const RoomVoiceSeat = require("./models/RoomVoiceSeat");
const EmailChallenge = require("./models/EmailChallenge");

const port = Number(process.env.PORT || 5000);
const host = process.env.HOST || undefined;
const production = process.env.NODE_ENV === "production";
const distributed = process.env.DISTRIBUTED_BOARD_SYNC === "true";
let shuttingDown = false;
const redis = [];
const { app, server, io, boardFeed } = createApplication({
  distributed,
  staticDir: production ? path.resolve(__dirname, "../client/dist") : undefined,
  isReady: () => !shuttingDown && redis.every((client) => client.isReady),
});

async function start() {
  if (!process.env.MONGODB_URL) throw new Error("MONGODB_URL is required");
  if (production && !process.env.CLIENT_URL?.startsWith("https://")) throw new Error("Production CLIENT_URL requires HTTPS");
  if (process.env.GOOGLE_CLIENT_ID && (!process.env.JWT_SECRET || !process.env.GOOGLE_CLIENT_SECRET)) {
    throw new Error("Google sign-in requires GOOGLE_CLIENT_SECRET and JWT_SECRET");
  }

  await connectDB();
  await Promise.all([Board.init(), Stroke.init(), Session.init(), User.init(), RoomMessage.init(), RoomVoiceSeat.init(), EmailChallenge.init()]);
  if (boardFeed) await BoardEvent.init();
  if (process.env.GROQ_API_KEY) await FlowchartUsage.init();

  if (process.env.REDIS_URL) {
    const { createAdapter } = require("@socket.io/redis-adapter");
    const { createClient } = require("redis");
    const pub = createClient({ url: process.env.REDIS_URL, socket: { reconnectStrategy: (attempt) => attempt < 5 ? 500 : false } });
    const sub = pub.duplicate();
    redis.push(pub, sub);
    for (const client of redis) client.on("error", (error) => console.error("Redis error:", error.message));
    await Promise.all(redis.map((client) => client.connect()));
    io.adapter(createAdapter(pub, sub));
    app.set("roomLimitsRedis", { client: pub, namespace: mongoose.connection.name });
  }

  if (boardFeed) await boardFeed.start();
  server.listen(port, host, () => console.log(`Whiteboard server listening on ${server.address().port}`));
}

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  const deadline = setTimeout(() => process.exit(1), 10000);
  deadline.unref();
  await boardFeed?.stop();
  await io.close();
  for (const client of redis) if (client.isOpen) client.destroy();
  await mongoose.disconnect();
  clearTimeout(deadline);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown().catch((error) => {
    console.error("Shutdown failed:", error.message);
    process.exitCode = 1;
  }));
}

server.on("error", (error) => {
  console.error("HTTP server failed:", error.message);
  process.exitCode = 1;
  shutdown().catch(() => process.exit(1));
});
start().catch((error) => {
  console.error("Startup failed:", error.message);
  process.exitCode = 1;
  shutdown().catch(() => process.exit(1));
});

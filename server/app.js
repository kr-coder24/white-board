const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const http = require("node:http");
const path = require("node:path");
const mongoose = require("mongoose");
const { Server } = require("socket.io");
const setupSocket = require("./sockets");
const authRoutes = require("./routes/auth");
const { createOAuthRoutes } = require("./routes/oauth");
const boardRoutes = require("./routes/boards");
const shareRoutes = require("./routes/share");
const flowchartRoutes = require("./routes/flowcharts");
const roomRoutes = require("./routes/rooms");

function createApplication({ clientUrl = process.env.CLIENT_URL || "http://localhost:5173", staticDir, isReady = () => true, distributed = false } = {}) {
  const client = new URL(clientUrl);
  const origins = [client.origin];
  if (process.env.NODE_ENV === "development" && ["localhost", "127.0.0.1"].includes(client.hostname)) {
    const alias = new URL(client);
    alias.hostname = client.hostname === "localhost" ? "127.0.0.1" : "localhost";
    origins.push(alias.origin);
  }
  const app = express();
  const server = http.createServer(app);
  const allowsOrigin = (req) => !req.headers.origin || origins.includes(req.headers.origin);
  const io = new Server(server, {
    cors: { origin: origins, credentials: true },
    allowRequest: (req, callback) => callback(null, allowsOrigin(req)),
    maxHttpBufferSize: 3_000_000,
  });

  const trustProxy = process.env.TRUST_PROXY || (process.env.RENDER === "true" ? "1" : undefined);
  if (trustProxy) app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  app.disable("x-powered-by");
  app.set("io", io);
  app.set("distributedBoardSync", distributed);
  const boardFeed = setupSocket(io, { distributed });
  app.use(helmet({ contentSecurityPolicy: { directives: {
    imgSrc: ["'self'", "data:", "blob:", "https://lh3.googleusercontent.com"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
    connectSrc: ["'self'", ...origins.flatMap((origin) => [origin, origin.replace(/^http/, "ws")])],
    upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null,
  } } }));
  app.use("/api", cors({ origin: origins, credentials: true }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !allowsOrigin(req)) {
      return res.status(403).json({ message: "Request origin is not allowed" });
    }
    next();
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: (req) => ["/me", "/logout", "/options", "/google/enabled"].includes(req.path),
    message: { message: "Too many sign-in attempts. Try again later." },
  });

  app.get("/api/health", (req, res) => {
    const dbOk = mongoose.connection.readyState === 1;
    const ok = dbOk && isReady() && (!boardFeed || boardFeed.isReady());
    res.status(ok ? 200 : 503).json({ ok, db: dbOk ? "connected" : "disconnected" });
  });
  app.get("/api/live", (req, res) => res.json({ ok: true }));

  app.use("/api/auth", authLimiter, express.json({ limit: "16kb" }), authRoutes, createOAuthRoutes(origins));
  app.use("/api/boards", express.json({ limit: "10mb" }), boardRoutes);
  app.use("/api/share", shareRoutes);
  app.use("/api/ai", flowchartRoutes);
  app.use("/api/rooms", roomRoutes);
  app.use("/api", (req, res) => res.status(404).json({ message: "Not found" }));

  if (staticDir) {
    app.use(express.static(staticDir, { index: false }));
    app.get(/^\/(?!assets\/)[^.]*$/, (req, res) => {
      res.sendFile(path.join(staticDir, "index.html"), { headers: { "Cache-Control": "no-cache" } });
    });
  }
  app.use((req, res) => res.status(404).json({ message: "Not found" }));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === "entity.too.large") return res.status(413).json({ message: "Request is too large" });
    if (error.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON" });
    if (error.type === "encoding.unsupported") return res.status(415).json({ message: "Unsupported request encoding" });
    console.error("Request failed:", error.message);
    res.status(500).json({ message: "Server error" });
  });

  return { app, server, io, boardFeed };
}

module.exports = { createApplication };

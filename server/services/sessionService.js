const { createHash, randomBytes } = require("node:crypto");
const Session = require("../models/Session");

const SESSION_COOKIE = "wb_session";
const SESSION_MS = 24 * 60 * 60 * 1000;
const cookieOptions = () => ({ httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });

function readCookie(headers, name) {
  return headers.cookie?.split(";").map((entry) => entry.trim()).find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1);
}

function sessionId(headers) {
  const token = readCookie(headers, SESSION_COOKIE);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}

async function startSession(req, res, userId) {
  const previous = sessionId(req.headers);
  const token = randomBytes(32).toString("hex");
  await Session.create({ _id: createHash("sha256").update(token).digest("hex"), userId, expiresAt: new Date(Date.now() + SESSION_MS) });
  await revokeSession(req, previous);
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MS });
}

async function revokeSession(req, id = sessionId(req.headers)) {
  if (!id) return;
  await Session.deleteOne({ _id: id });
  const sockets = req.app.get("io")?.in(`session:${id}`);
  sockets?.emit("session-ended");
  sockets?.disconnectSockets(true);
}

function getSession(headers) {
  const id = sessionId(headers);
  return id ? Session.findOne({ _id: id, expiresAt: { $gt: new Date() } }).lean() : null;
}

function userPayload(user) {
  return { id: user._id, name: user.name, email: user.email, color: user.color, avatar: user.avatar, googleConnected: Boolean(user.googleId) };
}

module.exports = { SESSION_COOKIE, cookieOptions, readCookie, getSession, startSession, revokeSession, userPayload };

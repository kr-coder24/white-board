const express = require("express");
const User = require("../models/User");
const { auth } = require("../middleware/auth");
const { startSession, revokeSession, userPayload, cookieOptions, SESSION_COOKIE } = require("../services/sessionService");
const { emailSignUp, sendEmailCode, consumeEmailCode } = require("../services/emailVerification");
const { normalizeEmail } = require("../utils/email");

const router = express.Router();

router.post("/email/send-code", async (req, res) => {
  if (emailSignUp() !== "verify") return res.status(503).json({ message: "Email verification is unavailable." });
  const email = normalizeEmail(req.body?.email);
  if (!email) return res.status(400).json({ message: "Enter a valid email address." });
  const { status, ...result } = await sendEmailCode(email);
  res.status(status).json(result);
});

router.post("/register", async (req, res) => {
  const { name, password } = req.body || {};
  const email = normalizeEmail(req.body?.email);
  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 50) {
    return res.status(400).json({ message: "Enter a name between 2 and 50 characters." });
  }
  if (!email) return res.status(400).json({ message: "Enter a valid email address." });
  if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password) > 72) {
    return res.status(400).json({ message: "Use at least 8 characters and at most 72 bytes for your password" });
  }
  const signUp = emailSignUp();
  if (signUp === "off") return res.status(503).json({ message: "New accounts can use Continue with Google. Email registration is unavailable." });
  if (signUp === "verify" && !await consumeEmailCode(email, req.body.challengeId, req.body.code)) {
    return res.status(400).json({ message: "Enter a valid verification code or request a new one." });
  }
  let user;
  try {
    user = await User.create({ name, email, password, ...(signUp === "verify" && { emailVerifiedAt: new Date() }) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "Email already registered" });
    throw error;
  }
  await startSession(req, res, user._id);
  res.status(201).json({ user: userPayload(user) });
});

router.post("/login", async (req, res) => {
  // Keep older accounts accessible if their email predates the registration format checks.
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const address = normalizeEmail(email) || email;
  const { password } = req.body || {};
  if (!email || email.length > 254 || typeof password !== "string" || !password || Buffer.byteLength(password) > 1024) {
    return res.status(400).json({ message: "Invalid credentials" });
  }
  const user = await User.findOne({ email: address }).select("+password") ||
    (address !== email && await User.findOne({ email }).select("+password"));
  if (!user || !await user.comparePassword(password)) return res.status(400).json({ message: "Invalid credentials" });
  await startSession(req, res, user._id);
  res.json({ user: userPayload(user) });
});

router.post("/logout", async (req, res) => {
  await revokeSession(req);
  res.clearCookie(SESSION_COOKIE, cookieOptions());
  res.sendStatus(204);
});

router.get("/me", auth, (req, res) => {
  res.json({ user: userPayload(req.user) });
});

module.exports = router;

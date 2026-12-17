const express = require("express");
const User = require("../models/User");
const { auth } = require("../middleware/auth");
const { startSession, revokeSession, userPayload, cookieOptions, SESSION_COOKIE } = require("../services/sessionService");
const { emailSignUp, sendEmailCode, consumeEmailCode } = require("../services/emailVerification");
const { firebaseEmailEnabled, startFirebaseRegistration, authenticateFirebase, sendVerification } = require("../services/firebaseEmailAuth");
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
  if (signUp === "firebase") {
    if (await User.exists({ email })) {
      return res.status(409).json({ message: "That email already has an account. Use your original sign-in method." });
    }
    const result = await startFirebaseRegistration({ name: name.trim(), email, password });
    if (result.status !== 202) return res.status(result.status).json({ message: result.message });
    return res.status(202).json({ verificationRequired: true });
  }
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

const invalidCredentials = (res) => res.status(400).json({ message: "Invalid credentials" });

async function firebaseUser(existing, account, email) {
  if (existing) return existing.firebaseIdentity === account.firebaseIdentity ? existing : null;
  try {
    const name = account.name.length >= 2 ? account.name : "Sketchit user";
    return await User.create({ name, email, firebaseIdentity: account.firebaseIdentity, emailVerifiedAt: new Date() });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return User.findOne({ email, firebaseIdentity: account.firebaseIdentity });
  }
}

router.post("/login", async (req, res) => {
  // Keep older accounts accessible if their email predates the registration format checks.
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const address = normalizeEmail(email) || email;
  const { password } = req.body || {};
  if (!email || email.length > 254 || typeof password !== "string" || !password || Buffer.byteLength(password) > 1024) {
    return invalidCredentials(res);
  }
  let user = await User.findOne({ email: address }).select("+password") ||
    (address !== email && await User.findOne({ email }).select("+password"));
  if (!user || !await user.comparePassword(password)) {
    if (!firebaseEmailEnabled() || !normalizeEmail(address) || (user && !user.firebaseIdentity)) {
      return invalidCredentials(res);
    }
    const account = await authenticateFirebase(address, password);
    if (!account.idToken) return res.status(account.status).json({ message: account.message });
    if (user && user.firebaseIdentity !== account.firebaseIdentity) return invalidCredentials(res);
    if (!account.emailVerified) {
      return res.status(403).json({ code: "email_verification_required", message: "Verify your email address before signing in." });
    }
    user = await firebaseUser(user, account, address);
    if (!user) return invalidCredentials(res);
  }
  await startSession(req, res, user._id);
  res.json({ user: userPayload(user) });
});

router.post("/email/resend-verification", async (req, res) => {
  if (!firebaseEmailEnabled()) return res.status(503).json({ message: "Email verification is unavailable." });
  const email = normalizeEmail(req.body?.email);
  const { password } = req.body || {};
  if (!email || typeof password !== "string" || !password || Buffer.byteLength(password) > 1024) {
    return invalidCredentials(res);
  }
  const account = await authenticateFirebase(email, password);
  if (!account.idToken) return res.status(account.status).json({ message: account.message });
  if (account.emailVerified) return res.status(409).json({ message: "Your address is already verified. You can sign in." });
  const sent = await sendVerification(account.idToken);
  if (!sent.result) return res.status(sent.status).json({ message: sent.message });
  res.sendStatus(202);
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

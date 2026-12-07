const express = require("express");
const User = require("../models/User");
const { optionalAuth } = require("../middleware/auth");
const { createGooglePassport, readGoogleTransaction, clearGoogleTransaction, CALLBACK_PATH } = require("../config/passport");
const { startSession, getSession } = require("../services/sessionService");
const { emailSignUp } = require("../services/emailVerification");

function destination(path) {
  return typeof path === "string" && /^\/(?:dashboard|board\/(?:share\/)?[a-zA-Z0-9_-]{1,100}|room\/[a-fA-F0-9]{24})$/.test(path) ? path : "/dashboard";
}

function callbackUrl(origin) {
  const fallback = new URL(CALLBACK_PATH, origin).href;
  if (!process.env.GOOGLE_CALLBACK_URL) return fallback;
  const configured = new URL(process.env.GOOGLE_CALLBACK_URL);
  const browser = new URL(origin);
  // A local frontend and backend can share the host cookie even on different ports.
  const sameLocalHost = process.env.NODE_ENV === "development" && browser.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(browser.hostname) && configured.hostname === browser.hostname && configured.protocol === browser.protocol;
  return configured.origin === origin || sameLocalHost ? configured.href : fallback;
}

async function accountFor(profile, transaction, req) {
  const { googleId, email } = profile;
  const linked = await User.findOne({ googleId });
  if (transaction.linkSession) {
    const current = await getSession(req.headers);
    if (!current || current._id !== transaction.linkSession) return { error: "link_session_ended" };
    if (linked && !linked._id.equals(current.userId)) return { error: "google_already_linked" };
    const user = await User.findOneAndUpdate(
      { _id: current.userId, email, $or: [{ googleId }, { googleId: { $exists: false } }] },
      { $set: { googleId, emailVerifiedAt: new Date() } }, { returnDocument: "after" }
    );
    return user ? { user } : { error: "link_email_mismatch" };
  }
  if (linked) return { user: linked };
  if (await User.exists({ email })) return { error: "account_exists" };
  const user = await User.create({ ...profile, emailVerifiedAt: new Date() });
  return { user };
}

function createOAuthRoutes(origins) {
  const router = express.Router();
  const passport = createGooglePassport();
  router.get("/options", (_req, res) => res.json({ google: Boolean(passport), emailSignUp: emailSignUp() }));
  router.get("/google/enabled", (_req, res) => res.json({ enabled: Boolean(passport) }));

  router.get("/google", optionalAuth, async (req, res, next) => {
    if (!passport) return res.status(503).json({ message: "Google sign-in is unavailable" });
    const origin = origins.includes(req.query.origin) ? req.query.origin : origins[0];
    const linking = req.query.link === "1";
    const existing = linking && req.user && await getSession(req.headers);
    if (linking && !existing) return res.status(401).json({ message: "Sign in before connecting Google" });
    const state = { origin, returnTo: destination(req.query.returnTo), ...(existing && { linkSession: existing._id }) };
    passport.authenticate("google", {
      session: false, callbackURL: callbackUrl(origin), scope: ["openid", "profile", "email"], prompt: "select_account", state,
      ...(existing && { loginHint: req.user.email }),
    })(req, res, next);
  });

  router.get("/google/callback", (req, res, next) => {
    const transaction = readGoogleTransaction(req);
    const trusted = transaction && origins.includes(transaction.origin) && transaction.state === req.query.state;
    const origin = trusted ? transaction.origin : origins[0];
    const fail = (code) => {
      const url = new URL("/auth/callback", origin);
      url.searchParams.set("error", code);
      if (trusted) url.searchParams.set("returnTo", destination(transaction.returnTo));
      res.redirect(url.href);
    };
    if (!passport) return fail("not_configured");
    if (!trusted) return fail("auth_failed");
    clearGoogleTransaction(res);
    if (req.query.error === "access_denied") return fail("access_denied");
    if (typeof req.query.code !== "string" || !req.query.code) return fail("auth_failed");

    passport.authenticate("google", { session: false, callbackURL: callbackUrl(origin) }, async (error, profile, info) => {
      if (error || !profile) return fail(info?.code === "email_unverified" ? info.code : "auth_failed");
      try {
        let result;
        try {
          result = await accountFor(profile, transaction, req);
        } catch (failure) {
          if (failure.code !== 11000) throw failure;
          if (transaction.linkSession) return fail("google_already_linked");
          result = { user: await User.findOne({ googleId: profile.googleId }), error: "account_exists" };
        }
        if (!result.user) return fail(result.error);
        await startSession(req, res, result.user._id);
        res.redirect(new URL(destination(transaction.returnTo), origin).href);
      } catch (failure) {
        next(failure);
      }
    })(req, res, next);
  });
  return router;
}

module.exports = { createOAuthRoutes };

const { randomBytes } = require("node:crypto");
const jwt = require("jsonwebtoken");
const { Passport } = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const { readCookie, cookieOptions } = require("../services/sessionService");
const { normalizeEmail } = require("../utils/email");

const CALLBACK_PATH = "/api/auth/google/callback";
const transactionCookie = "wb_oauth";
const transactionOptions = () => ({ ...cookieOptions(), path: CALLBACK_PATH });

function readGoogleTransaction(req) {
  const cookie = readCookie(req.headers, transactionCookie);
  if (!cookie) return null;
  try {
    return jwt.verify(cookie, process.env.JWT_SECRET, { algorithms: ["HS256"], audience: "whiteboard-google" });
  } catch {
    return null;
  }
}

function clearGoogleTransaction(res) {
  res.clearCookie(transactionCookie, transactionOptions());
}

function createGooglePassport() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET || !process.env.JWT_SECRET) return null;
  const passport = new Passport();
  passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    pkce: "S256",
    store: {
      store(req, verifier, details, _meta, callback) {
        const state = randomBytes(32).toString("hex");
        const transaction = jwt.sign({ ...details, state, verifier }, process.env.JWT_SECRET, {
          algorithm: "HS256", expiresIn: "10m", audience: "whiteboard-google",
        });
        req.res.cookie(transactionCookie, transaction, { ...transactionOptions(), maxAge: 600_000 });
        callback(null, state);
      },
      verify(req, state, _meta, callback) {
        const transaction = readGoogleTransaction(req);
        callback(null, Boolean(transaction && transaction.state === state) && transaction.verifier);
      },
    },
  }, (_accessToken, _refreshToken, profile, done) => {
    const email = normalizeEmail(profile.emails?.find((entry) => entry.verified === true)?.value);
    if (!profile.id || !email) return done(null, false, { code: "email_unverified" });
    const displayName = (profile.displayName || email.split("@")[0]).trim();
    done(null, {
      googleId: profile.id, email, name: displayName.length < 2 ? "Google user" : displayName.slice(0, 50),
      avatar: profile.photos?.[0]?.value || null,
    });
  }));
  return passport;
}

module.exports = { createGooglePassport, readGoogleTransaction, clearGoogleTransaction, CALLBACK_PATH };

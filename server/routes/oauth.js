const express = require("express");
const jwt = require("jsonwebtoken");
const { passport, configurePassport } = require("../config/passport");

const router = express.Router();
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";
const googleEnabled = configurePassport();

function issueToken(user) {
  return jwt.sign({ userId: user._id }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
}

function userPayload(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    color: user.color,
    avatar: user.avatar,
  };
}

// GET /api/auth/google — redirect to Google
router.get("/google", (req, res, next) => {
  if (!googleEnabled) {
    return res.status(503).json({
      message: "Google sign-in is not configured on this server",
    });
  }
  passport.authenticate("google", {
    scope: ["profile", "email"],
    session: false,
  })(req, res, next);
});

// GET /api/auth/google/callback
router.get("/google/callback", (req, res, next) => {
  if (!googleEnabled) {
    return res.redirect(`${CLIENT_URL}/auth/callback?error=not_configured`);
  }

  passport.authenticate("google", {
    session: false,
    failureRedirect: `${CLIENT_URL}/auth/callback?error=auth_failed`,
  })(req, res, next);
}, (req, res) => {
  const token = issueToken(req.user);
  res.redirect(`${CLIENT_URL}/auth/callback?token=${token}`);
});

// GET /api/auth/google/enabled — client checks if button should show
router.get("/google/enabled", (_req, res) => {
  res.json({ enabled: googleEnabled });
});

module.exports = router;

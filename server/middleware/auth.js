const User = require("../models/User");
const { getSession } = require("../services/sessionService");

async function optionalAuth(req, res, next) {
  const session = await getSession(req.headers);
  if (session) {
    const user = await User.findById(session.userId);
    if (user) {
      req.user = user;
      req.userId = user._id;
    }
  }
  next();
}

async function auth(req, res, next) {
  await optionalAuth(req, res, () => {
    if (req.user) next();
    else res.status(401).json({ message: "Sign in to continue" });
  });
}

module.exports = { auth, optionalAuth };

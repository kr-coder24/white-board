const { createHmac, randomBytes, randomInt } = require("node:crypto");
const EmailChallenge = require("../models/EmailChallenge");
const { firebaseEmailEnabled } = require("./firebaseEmailAuth");

const CODE_LIFETIME_MS = 10 * 60_000;
const RESEND_MS = 60_000;
const MAX_ATTEMPTS = 5;
const hashCode = (id, code) => createHmac("sha256", process.env.RESEND_API_KEY).update(`${id}:${code}`).digest("hex");

function emailSignUp() {
  if (firebaseEmailEnabled()) return "firebase";
  if (process.env.RESEND_API_KEY && process.env.AUTH_EMAIL_FROM) return "verify";
  return process.env.NODE_ENV === "production" ? "off" : "local";
}

async function sendEmailCode(email) {
  const now = new Date();
  const challengeId = randomBytes(24).toString("hex");
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  try {
    await EmailChallenge.updateOne({ _id: email, resendAt: { $lte: now } }, { $set: {
      challengeId, codeHash: hashCode(challengeId, code), attempts: 0,
      resendAt: new Date(now.getTime() + RESEND_MS), expiresAt: new Date(now.getTime() + CODE_LIFETIME_MS),
    } }, { upsert: true });
  } catch (error) {
    if (error.code === 11000) return { status: 429, message: "Wait one minute before requesting another code." };
    throw error;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.AUTH_EMAIL_FROM, to: [email], subject: "Your Sketchit verification code",
        text: `Your Sketchit verification code is ${code}. It expires in 10 minutes. Enter it in the window where you started signing up. You can ignore this email if you didn't request it.` }),
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error("Email provider did not accept the message");
    return { status: 202, challengeId };
  } catch {
    await EmailChallenge.deleteOne({ _id: email, challengeId });
    return { status: 503, message: "We couldn't send the email. Try again in a moment." };
  }
}

async function consumeEmailCode(email, id, code) {
  if (typeof id !== "string" || !/^[a-f0-9]{48}$/.test(id) || typeof code !== "string" || !/^\d{8}$/.test(code)) return false;
  const challenge = { _id: email, challengeId: id, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_ATTEMPTS } };
  const hash = hashCode(id, code);
  const used = await EmailChallenge.deleteOne({ ...challenge, codeHash: hash });
  if (used.deletedCount) return true;
  await EmailChallenge.updateOne({ ...challenge, codeHash: { $ne: hash } }, { $inc: { attempts: 1 } });
  return false;
}

module.exports = { emailSignUp, sendEmailCode, consumeEmailCode };

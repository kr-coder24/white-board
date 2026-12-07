const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  _id: String,
  challengeId: String,
  codeHash: String,
  expiresAt: Date,
  resendAt: Date,
  attempts: Number,
}, { versionKey: false });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("EmailChallenge", schema);

const mongoose = require("mongoose");

const boardEventSchema = new mongoose.Schema({
  boardId: { type: mongoose.Schema.Types.ObjectId, required: true },
  revision: { type: Number, required: true },
  kind: { type: String, enum: ["edit", "access", "deleted"], required: true },
  receipt: String,
  payload: mongoose.Schema.Types.Mixed,
  payloadBytes: Number,
  createdAt: { type: Date, default: Date.now },
});

boardEventSchema.index({ boardId: 1, revision: 1 }, { unique: true });
boardEventSchema.index({ boardId: 1, receipt: 1 }, { unique: true, partialFilterExpression: { receipt: { $exists: true } } });
boardEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

module.exports = mongoose.model("BoardEvent", boardEventSchema);

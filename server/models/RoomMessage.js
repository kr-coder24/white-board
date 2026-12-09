const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  _id: String,
  boardId: { type: mongoose.Schema.Types.ObjectId, required: true },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  name: String,
  text: String,
  ai: { type: String, enum: ["pending", "done", "failed"] },
  reply: String,
  createdAt: { type: Date, required: true },
}, { versionKey: false });
schema.index({ boardId: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model("RoomMessage", schema);

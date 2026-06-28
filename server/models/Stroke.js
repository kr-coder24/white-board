const mongoose = require("mongoose");

const strokeSchema = new mongoose.Schema(
  {
    boardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Board",
      required: true,
      index: true,
    },
    strokeId: { type: String, required: true },
    type: {
      type: String,
      enum: ["pen", "rect", "ellipse", "line", "arrow", "text", "image", "sticky"],
      required: true,
    },
    points: [{ x: Number, y: Number }],
    bounds: { x: Number, y: Number, w: Number, h: Number },
    start: { x: Number, y: Number },
    end: { x: Number, y: Number },
    text: String,
    position: { x: Number, y: Number },
    fontSize: { type: Number, default: 16 },
    src: String,
    votes: [{ userId: String, userName: String }],
    style: {
      color: { type: String, default: "#ffffff" },
      width: { type: Number, default: 2 },
      opacity: { type: Number, default: 1 },
      fillColor: String,
      dash: { type: String, enum: ["solid", "dashed", "dotted"] },
    },
    zIndex: { type: Number, default: 0 },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    userName: String,
    isDeleted: { type: Boolean, default: false },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

strokeSchema.index({ boardId: 1, strokeId: 1 }, { unique: true });
strokeSchema.index({ boardId: 1, isDeleted: 1, zIndex: 1 });

module.exports = mongoose.model("Stroke", strokeSchema);

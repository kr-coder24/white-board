const mongoose = require("mongoose");
const { STROKE_TYPES } = require("../utils/validateStroke");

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
      enum: STROKE_TYPES,
      required: true,
    },
    points: [{ x: Number, y: Number }],
    breaks: { type: [Number], default: undefined },
    bounds: { x: Number, y: Number, w: Number, h: Number },
    start: { x: Number, y: Number },
    end: { x: Number, y: Number },
    text: String,
    position: { x: Number, y: Number },
    fontSize: { type: Number, default: 16 },
    fontFamily: { type: String, enum: ["sans", "hand", "mono"] },
    src: String,
    assetId: String,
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
    recentOperations: { type: [String], select: false },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

strokeSchema.index({ boardId: 1, strokeId: 1 }, { unique: true });
strokeSchema.index({ boardId: 1, isDeleted: 1, zIndex: 1, timestamp: 1, strokeId: 1 });

module.exports = mongoose.model("Stroke", strokeSchema);

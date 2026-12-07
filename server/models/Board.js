const mongoose = require("mongoose");
const { STROKE_TYPES } = require("../utils/validateStroke");

const strokeSchema = new mongoose.Schema(
  {
    strokeId: { type: String, required: true },
    type: {
      type: String,
      enum: STROKE_TYPES,
      required: true,
    },
    points: [{ x: Number, y: Number }], // For pen tool
    breaks: { type: [Number], default: undefined },
    bounds: {
      x: Number,
      y: Number,
      w: Number,
      h: Number,
    }, // For rect/ellipse
    start: { x: Number, y: Number }, // For line tool
    end: { x: Number, y: Number },   // For line tool
    text: String,          // For text tool
    position: { x: Number, y: Number }, // For text tool position
    fontSize: { type: Number, default: 16 },
    fontFamily: { type: String, enum: ["sans", "hand", "mono"] },
    style: {
      color: { type: String, default: "#ffffff" },
      width: { type: Number, default: 2 },
      opacity: { type: Number, default: 1 },
      fillColor: { type: String },
      dash: { type: String, enum: ["solid", "dashed", "dotted"] },
    },
    zIndex: { type: Number, default: 0 },
    src: String,
    assetId: String,
    votes: [{ userId: String, userName: String }],
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    userName: String,
    isDeleted: { type: Boolean, default: false },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const boardSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      default: "Untitled Board",
      trim: true,
      maxlength: 120,
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    strokes: [strokeSchema],
    kind: { type: String, enum: ["board", "room"], default: "board" },
    strokeStorageVersion: Number,
    revision: Number,
    deletedAt: Date,
    shareId: {
      type: String,
      unique: true,
      sparse: true,
    },
    shareLinks: {
      view: { type: String, unique: true, sparse: true },
      edit: { type: String, unique: true, sparse: true },
    },
    shareMode: {
      type: String,
      enum: ["private", "view", "edit"],
      default: "private",
    },
    thumbnail: {
      type: String, // Base64 data URI for dashboard preview
      default: null,
    },
    collaborators: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        role: { type: String, enum: ["editor", "viewer"], default: "editor" },
      },
    ],
  },
  { timestamps: true }
);

boardSchema.index({ owner: 1 });

module.exports = mongoose.model("Board", boardSchema);
 
// Added missing schema fields 

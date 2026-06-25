const mongoose = require("mongoose");

const strokeSchema = new mongoose.Schema(
  {
    strokeId: { type: String, required: true },
    type: {
      type: String,
      enum: ["pen", "rect", "ellipse", "line", "arrow", "text", "image", "sticky"],
      required: true,
    },
    points: [{ x: Number, y: Number }], // For pen tool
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
    style: {
      color: { type: String, default: "#ffffff" },
      width: { type: Number, default: 2 },
      opacity: { type: Number, default: 1 },
      fillColor: { type: String },
      dash: { type: String, enum: ["solid", "dashed", "dotted"] },
    },
    zIndex: { type: Number, default: 0 },
    src: String,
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
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    strokes: [strokeSchema],
    shareId: {
      type: String,
      unique: true,
      sparse: true, // Allows null values while keeping uniqueness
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

// Index for faster share link lookups
boardSchema.index({ shareId: 1 });
boardSchema.index({ owner: 1 });

module.exports = mongoose.model("Board", boardSchema);
 
// Added missing schema fields 

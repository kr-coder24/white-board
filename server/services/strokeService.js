const Board = require("../models/Board");
const Stroke = require("../models/Stroke");

/** Load strokes — prefers separate collection; falls back to embedded array. */
async function getBoardStrokes(boardId) {
  const count = await Stroke.countDocuments({ boardId, isDeleted: false });
  if (count > 0) {
    return Stroke.find({ boardId, isDeleted: false })
      .sort({ zIndex: 1, timestamp: 1 })
      .lean();
  }

  const board = await Board.findById(boardId);
  if (!board) return [];
  return board.strokes.filter((s) => !s.isDeleted);
}

/** One-time migration: embedded strokes → Stroke collection. */
async function migrateEmbeddedStrokes(boardId) {
  const existing = await Stroke.countDocuments({ boardId });
  if (existing > 0) return;

  const board = await Board.findById(boardId);
  if (!board?.strokes?.length) return;

  const docs = board.strokes.map((s, i) => ({
    boardId,
    strokeId: s.strokeId,
    type: s.type,
    points: s.points,
    bounds: s.bounds,
    start: s.start,
    end: s.end,
    text: s.text,
    position: s.position,
    fontSize: s.fontSize,
    style: s.style,
    zIndex: s.zIndex ?? i,
    userId: s.userId,
    userName: s.userName,
    isDeleted: s.isDeleted || false,
    timestamp: s.timestamp || new Date(),
  }));

  await Stroke.insertMany(docs, { ordered: false }).catch(() => {});
}

async function findStroke(boardId, strokeId) {
  let stroke = await Stroke.findOne({ boardId, strokeId });
  if (stroke) return stroke;

  const board = await Board.findById(boardId);
  return board?.strokes.find((s) => s.strokeId === strokeId) || null;
}

async function addStroke(boardId, stroke, userId, userName) {
  const zIndex = stroke.zIndex ?? Date.now();
  const doc = {
    boardId,
    ...stroke,
    zIndex,
    userId,
    userName,
    isDeleted: false,
  };

  await Stroke.findOneAndUpdate(
    { boardId, strokeId: stroke.strokeId },
    doc,
    { upsert: true, returnDocument: 'after' }
  );

  // Keep embedded array in sync for backward compatibility
  await Board.findByIdAndUpdate(boardId, {
    $push: {
      strokes: { ...stroke, zIndex, userId, userName },
    },
  });
}

async function updateStrokeDoc(boardId, strokeId, updates) {
  await Stroke.findOneAndUpdate({ boardId, strokeId }, { $set: updates });
  await Board.findOneAndUpdate(
    { _id: boardId, "strokes.strokeId": strokeId },
    { $set: Object.fromEntries(Object.entries(updates).map(([k, v]) => [`strokes.$.${k}`, v])) }
  );
}

async function softDeleteStroke(boardId, strokeId) {
  await Stroke.findOneAndUpdate({ boardId, strokeId }, { isDeleted: true });
  await Board.findOneAndUpdate(
    { _id: boardId, "strokes.strokeId": strokeId },
    { $set: { "strokes.$.isDeleted": true } }
  );
}

async function restoreStroke(boardId, strokeId) {
  await Stroke.findOneAndUpdate({ boardId, strokeId }, { isDeleted: false });
  await Board.findOneAndUpdate(
    { _id: boardId, "strokes.strokeId": strokeId },
    { $set: { "strokes.$.isDeleted": false } }
  );
}

module.exports = {
  getBoardStrokes,
  migrateEmbeddedStrokes,
  findStroke,
  addStroke,
  updateStrokeDoc,
  softDeleteStroke,
  restoreStroke,
};
 
// Updated mongoose configuration 

const Board = require("../models/Board");
const Stroke = require("../models/Stroke");

const STORAGE_VERSION = 1;

async function migrateEmbeddedStrokes(boardId, session) {
  const board = await Board.findOne({ _id: boardId, deletedAt: null, strokeStorageVersion: { $ne: STORAGE_VERSION } })
    .select("strokes owner").session(session).lean();
  if (!board) return;

  const legacy = new Map();
  for (const stroke of board.strokes || []) {
    // Older template creation duplicated embedded entries. Prefer the first,
    // because updates to that array targeted the first matching element.
    if (!legacy.has(stroke.strokeId)) legacy.set(stroke.strokeId, stroke);
  }

  const operations = [...legacy.values()].map((stroke) => ({
    updateOne: {
      filter: { boardId, strokeId: stroke.strokeId },
      update: { $setOnInsert: {
        ...stroke,
        boardId,
        userId: stroke.userId || board.owner,
        isDeleted: stroke.isDeleted === true,
      } },
      upsert: true,
      timestamps: false,
    },
  }));
  if (operations.length) {
    await Stroke.bulkWrite(operations, { session });
    const missingImages = [...legacy.values()].filter((stroke) => stroke.type === "image" && (stroke.src || stroke.assetId))
      .map((stroke) => ({ updateOne: {
        filter: { boardId, strokeId: stroke.strokeId, src: { $exists: false }, assetId: { $exists: false } },
        update: { $set: stroke.assetId ? { assetId: stroke.assetId } : { src: stroke.src } },
        timestamps: false,
      } }));
    if (missingImages.length) await Stroke.bulkWrite(missingImages, { session });
  }
  await Board.updateOne({ _id: boardId, deletedAt: null }, {
    $set: { strokeStorageVersion: STORAGE_VERSION },
  }, { timestamps: false, session });
}

async function getBoardStrokes(boardId, session = null) {
  await migrateEmbeddedStrokes(boardId, session);
  return boardStrokesQuery(boardId, session);
}

function boardStrokesQuery(boardId, session) {
  return Stroke.find({ boardId, isDeleted: false })
    .sort({ zIndex: 1, timestamp: 1, strokeId: 1 }).session(session).lean();
}

function streamBoardStrokes(boardId, session) {
  return boardStrokesQuery(boardId, session).batchSize(24).cursor();
}

function findStroke(boardId, strokeId, session) {
  return Stroke.findOne({ boardId, strokeId }).select("+recentOperations").session(session).lean();
}

function strokeDocument(boardId, stroke, userId, userName) {
  return { ...stroke, boardId, userId, userName, zIndex: stroke.zIndex ?? Date.now() };
}

async function addStroke(boardId, stroke, userId, userName, operationId, session) {
  const [created] = await Stroke.create([{
    ...strokeDocument(boardId, stroke, userId, userName),
    recentOperations: [operationId],
  }], { session });
  return created.toObject();
}

async function insertTemplate(boardId, strokes, userId, userName) {
  if (strokes.length) {
    await Stroke.insertMany(strokes.map((stroke) => strokeDocument(boardId, stroke, userId, userName)));
  }
}

function updateStrokeDoc(boardId, strokeId, updates, operationId, session) {
  return Stroke.findOneAndUpdate({ boardId, strokeId, recentOperations: { $ne: operationId } }, {
    $set: updates,
    $push: { recentOperations: { $each: [operationId], $slice: -64 } },
  }, { session, returnDocument: "after", runValidators: true }).lean();
}

function publicStroke(stroke) {
  if (!stroke || stroke.isDeleted) return null;
  const { recentOperations, ...visible } = stroke;
  return visible;
}

module.exports = {
  STORAGE_VERSION,
  migrateEmbeddedStrokes,
  getBoardStrokes,
  streamBoardStrokes,
  findStroke,
  addStroke,
  insertTemplate,
  updateStrokeDoc,
  publicStroke,
};

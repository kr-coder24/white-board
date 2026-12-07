const express = require("express");
const { pipeline } = require("node:stream/promises");
const mongoose = require("mongoose");
const { nanoid } = require("nanoid");
const Board = require("../models/Board");
const Stroke = require("../models/Stroke");
const { auth } = require("../middleware/auth");
const strokes = require("../services/strokeService");
const { runBoardTask } = require("../services/boardQueue");
const { recordEvent, runTransaction } = require("../services/boardSync");
const { canReadBoard, getShareLinks } = require("../sockets/boardAuth");
const { applyPermissions, removeBoard } = require("../sockets");
const { validateStrokePayload, isId } = require("../utils/validateStroke");
const { saveImage, openImage } = require("../services/boardAssets");

const router = express.Router();
router.use(auth);

router.param("id", (req, res, next, id) => {
  if (!mongoose.isObjectIdOrHexString(id)) return res.status(404).json({ message: "Board not found" });
  req.boardId = id.toLowerCase();
  next();
});

function boardName(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 120) return null;
  return value.trim();
}

async function ownedBoard(req, res) {
  const board = await Board.findOne({ _id: req.boardId, deletedAt: null }).select("-strokes -thumbnail");
  if (!board) res.status(404).json({ message: "Board not found" });
  else if (String(board.owner) !== String(req.userId)) res.status(403).json({ message: "Only the owner can change this board" });
  else return board;
  return null;
}

router.get("/", async (req, res) => {
  const boards = await Board.find({
    deletedAt: null,
    $or: [{ owner: req.userId }, { "collaborators.userId": req.userId }],
  }).select("name owner kind thumbnail shareMode createdAt updatedAt").sort({ updatedAt: -1 }).lean();
  res.json({ boards });
});

router.post("/", async (req, res) => {
  const { name = "Untitled Board", templateStrokes = [], kind = "board" } = req.body || {};
  const title = boardName(name);
  if (!title) return res.status(400).json({ message: "Enter a board name up to 120 characters" });
  if (!["board", "room"].includes(kind)) return res.status(400).json({ message: "Invalid workspace type" });
  if (!Array.isArray(templateStrokes) || templateStrokes.length > 1000) {
    return res.status(400).json({ message: "A template can contain up to 1,000 elements" });
  }

  const elements = new Map();
  for (const raw of templateStrokes) {
    const result = validateStrokePayload(raw);
    if (!result.ok) return res.status(400).json({ message: result.message });
    if (elements.has(result.stroke.strokeId)) return res.status(400).json({ message: "Duplicate element ID" });
    elements.set(result.stroke.strokeId, result.stroke);
  }

  const board = new Board({ name: title, kind, owner: req.userId, strokeStorageVersion: strokes.STORAGE_VERSION });
  try {
    const prepared = [];
    for (const element of elements.values()) prepared.push(await saveImage(String(board._id), element));
    await strokes.insertTemplate(board._id, prepared, req.userId, req.user.name);
  } catch (error) {
    await Stroke.deleteMany({ boardId: board._id }).catch((cleanupError) => console.error("Template cleanup failed:", cleanupError.message));
    if (error.code === "INVALID_IMAGE") return res.status(400).json({ message: error.message });
    throw error;
  }
  await board.save();
  res.status(201).json({ board: {
    id: board._id, name: board.name, kind: board.kind, shareMode: board.shareMode,
    createdAt: board.createdAt, updatedAt: board.updatedAt,
  } });
});

router.get("/:id/assets/:assetId", async (req, res) => {
  const shareId = req.query.shareId;
  const unavailable = () => res.status(404).json({ message: "Image unavailable" });
  if (shareId !== undefined && !isId(shareId)) return unavailable();
  const access = await canReadBoard(req.boardId, req.userId, shareId);
  if (!access.ok) return unavailable();
  const image = await openImage(req.boardId, req.params.assetId);
  if (!image) return unavailable();
  res.set("Content-Type", image.contentType);
  if (image.size !== undefined) res.set("Content-Length", String(image.size));
  await pipeline(image.stream, res);
});

router.get("/:id", async (req, res) => {
  await runBoardTask(req.boardId, async () => {
    const access = await runTransaction(req.app.get("distributedBoardSync"), async (session) => {
      const access = await canReadBoard(req.boardId, req.userId, undefined, session);
      if (access.ok && req.query.includeStrokes !== "false") access.strokes = await strokes.getBoardStrokes(req.boardId, session);
      return access;
    });
    if (!access.ok) return res.status(access.code === "FORBIDDEN" ? 403 : 404).json({ message: "Board unavailable" });
    const { board, isOwner, canWrite } = access;
    res.json({ board: {
      id: board._id, name: board.name, kind: board.kind || "board", owner: board.owner, isOwner, canEdit: canWrite,
      shareMode: board.shareMode, ...(isOwner && { shareLinks: getShareLinks(board) }),
      createdAt: board.createdAt, updatedAt: board.updatedAt,
      ...(access.strokes && { strokes: access.strokes }),
    } });
  });
});

router.put("/:id", async (req, res) => {
  const name = boardName(req.body?.name);
  if (!name) return res.status(400).json({ message: "Enter a board name up to 120 characters" });
  const board = await ownedBoard(req, res);
  if (!board) return;
  board.name = name;
  await board.save();
  res.json({ board: { id: board._id, name: board.name } });
});

router.delete("/:id", async (req, res) => {
  await runBoardTask(req.boardId, async () => {
    const distributed = req.app.get("distributedBoardSync");
    const status = await runTransaction(distributed, async (session) => {
      const board = await Board.findById(req.boardId).select("owner deletedAt shareId shareLinks").session(session);
      if (!board) return 404;
      if (String(board.owner) !== String(req.userId)) return 403;
      if (!board.deletedAt) {
        board.deletedAt = new Date();
        board.shareId = undefined;
        board.shareLinks = undefined;
        await board.save({ session });
        if (session) await recordEvent(req.boardId, "deleted", null, session);
      }
      return 200;
    });
    if (status === 404) return res.status(404).json({ message: "Board not found" });
    if (status === 403) return res.status(403).json({ message: "Only the owner can delete this board" });
    const io = req.app.get("io");
    if (io && !distributed) await removeBoard(io, req.boardId);
    res.json({ message: "Board deleted" });
  });
});

router.put("/:id/thumbnail", async (req, res) => {
  const { thumbnail } = req.body || {};
  if (typeof thumbnail !== "string" || thumbnail.length > 200000 || !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(thumbnail)) {
    return res.status(400).json({ message: "Invalid thumbnail" });
  }
  const board = await ownedBoard(req, res);
  if (!board) return;
  await Board.updateOne({ _id: board._id, deletedAt: null }, { $set: { thumbnail } }, { timestamps: false });
  res.json({ ok: true });
});

async function changeShare(req, res) {
  const mode = req.method === "DELETE" ? req.params.mode : req.body?.mode;
  if (!["view", "edit"].includes(mode) && !(req.method === "PUT" && mode === "private")) {
    return res.status(400).json({ message: "Invalid share mode" });
  }
  await runBoardTask(req.boardId, async () => {
    const distributed = req.app.get("distributedBoardSync");
    const outcome = await runTransaction(distributed, async (session) => {
      const board = await Board.findOne({ _id: req.boardId, deletedAt: null }).select("owner collaborators shareLinks shareId shareMode").session(session);
      if (!board) return { status: 404 };
      if (String(board.owner) !== String(req.userId)) return { status: 403 };
      const links = getShareLinks(board);
      if (mode === "private") {
        delete links.view;
        delete links.edit;
      } else if (req.method === "DELETE") {
        delete links[mode];
      } else {
        links[mode] ||= nanoid(18);
        if (req.method === "PUT") delete links[mode === "view" ? "edit" : "view"];
      }
      board.set("shareLinks.view", links.view);
      board.set("shareLinks.edit", links.edit);
      board.shareMode = links.edit ? "edit" : links.view ? "view" : "private";
      board.shareId = undefined;
      await board.save({ session });
      if (session) await recordEvent(req.boardId, "access", board.toObject(), session);
      return { status: 200, board, links };
    });
    if (outcome.status === 404) return res.status(404).json({ message: "Board not found" });
    if (outcome.status === 403) return res.status(403).json({ message: "Only the owner can change this board" });
    const { board, links } = outcome;
    const io = req.app.get("io");
    if (io && !distributed) await applyPermissions(io, board);
    res.json({
      shareId: links[mode], shareMode: board.shareMode, shareLinks: links,
      ...(links[mode] && { shareUrl: `/board/share/${links[mode]}` }),
    });
  });
}

router.post("/:id/share", changeShare);
router.put("/:id/share", changeShare);
router.delete("/:id/share/:mode", changeShare);

module.exports = router;

const express = require("express");
const Board = require("../models/Board");
const { auth } = require("../middleware/auth");
const { nanoid } = require("nanoid");

const router = express.Router();

// GET /api/boards — List user's boards
router.get("/", auth, async (req, res) => {
  try {
    const boards = await Board.find({ owner: req.userId })
      .select("name thumbnail shareMode createdAt updatedAt")
      .sort({ updatedAt: -1 });

    res.json({ boards });
  } catch (err) {
    console.error("Get boards error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// POST /api/boards — Create new board
router.post("/", auth, async (req, res) => {
  try {
    const { name, templateStrokes } = req.body;
    const User = require("../models/User");
    const strokeService = require("../services/strokeService");
    const user = await User.findById(req.userId);

    const board = await Board.create({
      name: name || "Untitled Board",
      owner: req.userId,
      strokes: templateStrokes || [],
    });

    if (templateStrokes?.length) {
      for (const s of templateStrokes) {
        await strokeService.addStroke(board._id, s, req.userId, user?.name);
      }
    }

    res.status(201).json({
      board: {
        id: board._id,
        name: board.name,
        shareMode: board.shareMode,
        createdAt: board.createdAt,
        updatedAt: board.updatedAt,
      },
    });
  } catch (err) {
    console.error("Create board error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET /api/boards/:id — Get board with strokes
router.get("/:id", auth, async (req, res) => {
  try {
    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: "Board not found" });
    }

    // Check ownership or collaborator
    const isOwner = board.owner.toString() === req.userId.toString();
    const isCollaborator = board.collaborators.some(
      (c) => c.userId.toString() === req.userId.toString()
    );

    if (!isOwner && !isCollaborator) {
      return res.status(403).json({ message: "Access denied" });
    }

    res.json({
      board: {
        id: board._id,
        name: board.name,
        strokes: board.strokes.filter((s) => !s.isDeleted),
        shareMode: board.shareMode,
        shareId: board.shareId,
        isOwner,
        owner: board.owner,
        createdAt: board.createdAt,
        updatedAt: board.updatedAt,
      },
    });
  } catch (err) {
    console.error("Get board error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// PUT /api/boards/:id — Update board name
router.put("/:id", auth, async (req, res) => {
  try {
    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: "Board not found" });
    }
    if (board.owner.toString() !== req.userId.toString()) {
      return res.status(403).json({ message: "Only the owner can update this board" });
    }

    const { name } = req.body;
    if (name) board.name = name;
    await board.save();

    res.json({ board: { id: board._id, name: board.name } });
  } catch (err) {
    console.error("Update board error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// DELETE /api/boards/:id — Delete board
router.delete("/:id", auth, async (req, res) => {
  try {
    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: "Board not found" });
    }
    if (board.owner.toString() !== req.userId.toString()) {
      return res.status(403).json({ message: "Only the owner can delete this board" });
    }

    const boardId = req.params.id;
    await Board.findByIdAndDelete(boardId);
    const Stroke = require("../models/Stroke");
    await Stroke.deleteMany({ boardId });

    const io = req.app.get("io");
    io?.to(boardId).emit("board-deleted");

    res.json({ message: "Board deleted" });
  } catch (err) {
    console.error("Delete board error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// PUT /api/boards/:id/thumbnail — Save dashboard preview
router.put("/:id/thumbnail", auth, async (req, res) => {
  try {
    const board = await Board.findById(req.params.id);
    if (!board) return res.status(404).json({ message: "Board not found" });
    if (board.owner.toString() !== req.userId.toString()) {
      return res.status(403).json({ message: "Access denied" });
    }

    const { thumbnail } = req.body;
    if (!thumbnail || typeof thumbnail !== "string" || thumbnail.length > 200000) {
      return res.status(400).json({ message: "Invalid thumbnail" });
    }

    board.thumbnail = thumbnail;
    await board.save();
    res.json({ ok: true });
  } catch (err) {
    console.error("Thumbnail error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// POST /api/boards/:id/share — Generate share link
router.post("/:id/share", auth, async (req, res) => {
  try {
    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: "Board not found" });
    }
    if (board.owner.toString() !== req.userId.toString()) {
      return res.status(403).json({ message: "Only the owner can share this board" });
    }

    const { mode } = req.body; // "view" or "edit"
    if (!["view", "edit"].includes(mode)) {
      return res.status(400).json({ message: "Invalid share mode" });
    }

    // Generate share ID if not exists
    if (!board.shareId) {
      board.shareId = nanoid(12);
    }
    board.shareMode = mode;
    await board.save();

    res.json({
      shareId: board.shareId,
      shareMode: board.shareMode,
      shareUrl: `/board/share/${board.shareId}`,
    });
  } catch (err) {
    console.error("Share board error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

// PUT /api/boards/:id/share — Update share permissions
router.put("/:id/share", auth, async (req, res) => {
  try {
    const board = await Board.findById(req.params.id);
    if (!board) {
      return res.status(404).json({ message: "Board not found" });
    }
    if (board.owner.toString() !== req.userId.toString()) {
      return res.status(403).json({ message: "Only the owner can update share settings" });
    }

    const { mode } = req.body;
    if (!["private", "view", "edit"].includes(mode)) {
      return res.status(400).json({ message: "Invalid share mode" });
    }

    board.shareMode = mode;
    if (mode === "private") {
      board.shareId = null;
    }
    await board.save();

    res.json({ shareMode: board.shareMode });
  } catch (err) {
    console.error("Update share error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;

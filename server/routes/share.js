const express = require("express");
const Board = require("../models/Board");
const strokeService = require("../services/strokeService");
const { optionalAuth } = require("../middleware/auth");

const router = express.Router();

router.get("/:shareId", optionalAuth, async (req, res) => {
  try {
    const board = await Board.findOne({ shareId: req.params.shareId });
    if (!board) {
      return res.status(404).json({ message: "Shared board not found" });
    }

    if (board.shareMode === "private") {
      return res.status(403).json({ message: "This board is private" });
    }

    await strokeService.migrateEmbeddedStrokes(board._id);
    const strokes = await strokeService.getBoardStrokes(board._id);

    const isOwner = req.userId && board.owner.toString() === req.userId.toString();
    const canEdit = board.shareMode === "edit" && !!req.userId;

    res.json({
      board: {
        id: board._id,
        name: board.name,
        strokes,
        shareMode: board.shareMode,
        isOwner,
        canEdit,
        owner: board.owner,
      },
    });
  } catch (err) {
    console.error("Get shared board error:", err);
    res.status(500).json({ message: "Server error" });
  }
});

module.exports = router;

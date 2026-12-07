const express = require("express");
const Board = require("../models/Board");
const strokeService = require("../services/strokeService");
const { auth } = require("../middleware/auth");
const { runBoardTask } = require("../services/boardQueue");
const { runTransaction } = require("../services/boardSync");
const { canReadBoard } = require("../sockets/boardAuth");
const { isId } = require("../utils/validateStroke");

const router = express.Router();

router.get("/:shareId", auth, async (req, res) => {
  const { shareId } = req.params;
  const match = isId(shareId) && await Board.findOne({
    deletedAt: null,
    $or: [{ "shareLinks.view": shareId }, { "shareLinks.edit": shareId }, { shareId }],
  }).select("_id").lean();
  if (!match) return res.status(404).json({ message: "Shared board not found" });
  await runBoardTask(String(match._id), async () => {
    const access = await runTransaction(req.app.get("distributedBoardSync"), async (session) => {
      const access = await canReadBoard(String(match._id), req.userId, shareId, session);
      if (access.ok && req.query.includeStrokes !== "false") access.strokes = await strokeService.getBoardStrokes(match._id, session);
      return access;
    });
    if (!access.ok) {
      return res.status(404).json({ message: "Shared board not found" });
    }
    const { board, shareMode, isOwner, canWrite } = access;
    res.json({
      board: {
        id: board._id,
        name: board.name,
        kind: board.kind || "board",
        shareMode,
        isOwner,
        canEdit: canWrite,
        owner: board.owner,
        ...(access.strokes && { strokes: access.strokes }),
      },
    });
  });
});

module.exports = router;

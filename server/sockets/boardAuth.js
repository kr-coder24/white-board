const Board = require("../models/Board");
const mongoose = require("mongoose");

/**
 * Resolve read/write permissions for a board.
 * Interview explanation: same rules as REST — owner/collaborator OR valid share link.
 */
async function resolveBoardAccess(boardId, userId, shareIdFromClient) {
  if (!mongoose.Types.ObjectId.isValid(boardId)) {
    return { ok: false, code: "INVALID_ID" };
  }

  const board = await Board.findById(boardId);
  if (!board) {
    return { ok: false, code: "NOT_FOUND" };
  }

  const isOwner =
    userId && board.owner.toString() === userId.toString();
  const collaborator = userId
    ? board.collaborators.find((c) => c.userId.toString() === userId.toString())
    : null;
  const isCollaborator = !!collaborator;

  let canRead = isOwner || isCollaborator;
  let canWrite =
    isOwner || (isCollaborator && collaborator?.role === "editor");

  const validShareLink =
    board.shareMode !== "private" &&
    board.shareId &&
    shareIdFromClient &&
    shareIdFromClient === board.shareId;

  if (validShareLink) {
    canRead = true;
    if (board.shareMode === "edit" && userId) {
      canWrite = true;
    }
  }

  return {
    ok: true,
    board,
    canRead,
    canWrite,
    isOwner,
  };
}

async function canReadBoard(boardId, userId, shareId) {
  const result = await resolveBoardAccess(boardId, userId, shareId);
  if (!result.ok) return result;
  if (!result.canRead) return { ok: false, code: "FORBIDDEN" };
  return result;
}

async function canWriteBoard(boardId, userId, shareId) {
  const result = await resolveBoardAccess(boardId, userId, shareId);
  if (!result.ok) return result;
  if (!result.canWrite) return { ok: false, code: "FORBIDDEN" };
  return result;
}

function canMutateStroke(board, stroke, userId) {
  if (!stroke) return false;
  const isOwner = userId && board.owner.toString() === userId.toString();
  if (isOwner) return true;
  if (!stroke.userId) return false;
  return stroke.userId.toString() === userId.toString();
}

module.exports = {
  resolveBoardAccess,
  canReadBoard,
  canWriteBoard,
  canMutateStroke,
};

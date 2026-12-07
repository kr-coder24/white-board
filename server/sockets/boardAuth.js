const Board = require("../models/Board");
const mongoose = require("mongoose");

/**
 * Resolve read/write permissions for a board.
 * Interview explanation: same rules as REST — owner/collaborator OR valid share link.
 */
async function resolveBoardAccess(boardId, userId, shareIdFromClient, session = null) {
  if (typeof boardId !== "string" || !mongoose.isObjectIdOrHexString(boardId)) {
    return { ok: false, code: "INVALID_ID" };
  }

  const board = await Board.findOne({ _id: boardId, deletedAt: null })
    .select("name owner kind collaborators shareId shareLinks shareMode createdAt updatedAt revision").session(session).lean();
  if (!board) {
    return { ok: false, code: "NOT_FOUND" };
  }

  return { ok: true, board, ...boardPermissions(board, userId, shareIdFromClient) };
}

function getShareLinks(board) {
  return {
    // A legacy token could previously switch roles. Keep it usable as a view link.
    view: board.shareLinks?.view || (board.shareMode !== "private" ? board.shareId : undefined),
    edit: board.shareLinks?.edit,
  };
}

function boardPermissions(board, userId, shareIdFromClient) {
  if (shareIdFromClient) {
    const links = getShareLinks(board);
    const shareMode = shareIdFromClient === links.view ? "view" : shareIdFromClient === links.edit ? "edit" : "private";
    return {
      canRead: Boolean(userId && shareMode !== "private"),
      canWrite: Boolean(userId && shareMode === "edit"),
      isOwner: false,
      shareMode,
    };
  }
  const isOwner = Boolean(userId && String(board.owner) === String(userId));
  const collaborator = userId
    ? board.collaborators?.find((c) => String(c.userId) === String(userId))
    : null;
  const isCollaborator = !!collaborator;

  return { canRead: isOwner || isCollaborator, canWrite: isOwner || collaborator?.role === "editor", isOwner, shareMode: board.shareMode };
}

async function canReadBoard(boardId, userId, shareId, session) {
  const result = await resolveBoardAccess(boardId, userId, shareId, session);
  if (!result.ok) return result;
  if (!result.canRead) return { ok: false, code: "FORBIDDEN" };
  return result;
}

async function canWriteBoard(boardId, userId, shareId, session) {
  const result = await resolveBoardAccess(boardId, userId, shareId, session);
  if (!result.ok) return result;
  if (!result.canWrite) return { ok: false, code: "FORBIDDEN" };
  return result;
}

function canMutateStroke(board, stroke, userId) {
  if (!board || !stroke || !userId) return false;
  const isOwner = String(board.owner) === String(userId);
  if (isOwner) return true;
  if (!stroke.userId) return false;
  return String(stroke.userId || board.owner) === String(userId);
}

module.exports = {
  resolveBoardAccess,
  boardPermissions,
  getShareLinks,
  canReadBoard,
  canWriteBoard,
  canMutateStroke,
};

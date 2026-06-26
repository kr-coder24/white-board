const jwt = require("jsonwebtoken");
const User = require("../models/User");
const Board = require("../models/Board");
const { validateStrokePayload } = require("../utils/validateStroke");
const strokeService = require("../services/strokeService");
const {
  joinRoom,
  leaveRoom,
  getRoomUsers,
  removeSocketFromAllRooms,
} = require("./roomManager");
const { canReadBoard, canMutateStroke } = require("./boardAuth");

function leaveCurrentBoard(socket, io) {
  if (!socket.boardId) return;
  const boardId = socket.boardId;
  socket.leave(boardId);
  if (socket.user) {
    leaveRoom(boardId, socket.id);
    socket.to(boardId).emit("user-left", { userId: socket.user.userId });
    io.to(boardId).emit("room-users", getRoomUsers(boardId));
  }
  socket.boardId = null;
  socket.boardPermissions = null;
  socket.shareId = null;
}

function setupSocket(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (token) {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.userId);
        if (user) {
          socket.user = {
            userId: user._id.toString(),
            name: user.name,
            color: user.color,
          };
        }
      }
      next();
    } catch (err) {
      next();
    }
  });

  io.on("connection", (socket) => {
    console.log(
      `Socket connected: ${socket.id} (user: ${socket.user?.name || "guest"})`
    );

    socket.on("join-board", async ({ boardId, shareId }) => {
      try {
        if (!boardId) return;

        const userId = socket.user?.userId;
        const access = await canReadBoard(boardId, userId, shareId);

        if (!access.ok) {
          socket.emit("board-error", {
            message:
              access.code === "NOT_FOUND"
                ? "Board not found"
                : "Access denied",
          });
          return;
        }

        leaveCurrentBoard(socket, io);

        await strokeService.migrateEmbeddedStrokes(boardId);
        const strokes = await strokeService.getBoardStrokes(boardId);

        socket.join(boardId);
        socket.boardId = boardId;
        socket.shareId = shareId || null;
        socket.boardPermissions = {
          canRead: access.canRead,
          canWrite: access.canWrite,
        };

        if (socket.user) {
          joinRoom(boardId, socket.id, socket.user);
        }

        socket.emit("board-state", { strokes });

        if (socket.user) {
          socket.to(boardId).emit("user-joined", socket.user);
        }

        socket.emit("room-users", getRoomUsers(boardId));
      } catch (err) {
        console.error("Join board error:", err);
        socket.emit("board-error", { message: "Failed to join board" });
      }
    });

    socket.on("leave-board", () => {
      leaveCurrentBoard(socket, io);
    });

    socket.on("stroke-start", (data) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;
      socket.to(socket.boardId).emit("stroke-start", {
        ...data,
        userId: socket.user.userId,
        userName: socket.user.name,
        userColor: socket.user.color,
      });
    });

    socket.on("stroke-move", (data) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;
      socket.to(socket.boardId).emit("stroke-move", data);
    });

    socket.on("stroke-end", async (data) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;

      const validated = validateStrokePayload(data?.finalStroke);
      if (!validated.ok) {
        socket.emit("save-error", { message: validated.message });
        return;
      }

      const finalStroke = {
        ...validated.stroke,
        zIndex: validated.stroke.zIndex ?? Date.now(),
      };

      socket.to(socket.boardId).emit("stroke-end", {
        strokeId: data.strokeId,
        finalStroke,
        userId: socket.user.userId,
        userName: socket.user.name,
      });

      try {
        await strokeService.addStroke(
          socket.boardId,
          finalStroke,
          socket.user.userId,
          socket.user.name
        );
        socket.emit("save-confirmed", { strokeId: data.strokeId });
      } catch (err) {
        console.error("Save stroke error:", err);
        socket.emit("save-error", { message: "Failed to save stroke" });
      }
    });

    socket.on("stroke-update", async ({ strokeId, updates }) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;

      const stroke = await strokeService.findStroke(socket.boardId, strokeId);
      const board = await Board.findById(socket.boardId);
      if (!canMutateStroke(board, stroke, socket.user.userId)) return;

      const allowed = [
        "points", "bounds", "start", "end", "position", "text",
        "style", "zIndex", "votes", "src", "fontSize",
      ];
      const filtered = {};
      for (const k of allowed) {
        if (updates[k] !== undefined) filtered[k] = updates[k];
      }

      socket.to(socket.boardId).emit("stroke-update", { strokeId, updates: filtered });

      try {
        await strokeService.updateStrokeDoc(socket.boardId, strokeId, filtered);
      } catch (err) {
        console.error("Update stroke error:", err);
      }
    });

    socket.on("stroke-delete", async ({ strokeId }) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;

      const stroke = await strokeService.findStroke(socket.boardId, strokeId);
      const board = await Board.findById(socket.boardId);
      if (!canMutateStroke(board, stroke, socket.user.userId)) return;

      socket.to(socket.boardId).emit("stroke-delete", { strokeId });

      try {
        await strokeService.softDeleteStroke(socket.boardId, strokeId);
      } catch (err) {
        console.error("Delete stroke error:", err);
      }
    });

    socket.on("cursor-move", (data) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canRead)
        return;
      socket.to(socket.boardId).emit("cursor-move", {
        userId: socket.user.userId,
        name: socket.user.name,
        color: socket.user.color,
        x: data.x,
        y: data.y,
      });
    });

    socket.on("follow-viewport", ({ targetUserId }) => {
      if (!socket.boardId || !socket.user) return;
      io.to(socket.boardId).emit("follow-viewport", {
        followerId: socket.user.userId,
        targetUserId,
      });
    });

    socket.on("viewport-sync", (viewport) => {
      if (!socket.boardId || !socket.user) return;
      socket.to(socket.boardId).emit("viewport-sync", {
        userId: socket.user.userId,
        viewport,
      });
    });

    socket.on("vote-sticky", async ({ strokeId }) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;

      const stroke = await strokeService.findStroke(socket.boardId, strokeId);
      if (!stroke || stroke.type !== "sticky") return;

      const votes = stroke.votes || [];
      const already = votes.some((v) => v.userId === socket.user.userId);
      const newVotes = already
        ? votes.filter((v) => v.userId !== socket.user.userId)
        : [...votes, { userId: socket.user.userId, userName: socket.user.name }];

      await strokeService.updateStrokeDoc(socket.boardId, strokeId, { votes: newVotes });
      io.to(socket.boardId).emit("vote-sticky", { strokeId, votes: newVotes });
    });

    socket.on("undo", async ({ strokeId }) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;

      const stroke = await strokeService.findStroke(socket.boardId, strokeId);
      const board = await Board.findById(socket.boardId);
      if (!canMutateStroke(board, stroke, socket.user.userId)) return;

      socket.to(socket.boardId).emit("undo", { strokeId });

      try {
        await strokeService.softDeleteStroke(socket.boardId, strokeId);
      } catch (err) {
        console.error("Undo error:", err);
      }
    });

    socket.on("redo", async ({ strokeId, stroke }) => {
      if (!socket.boardId || !socket.user || !socket.boardPermissions?.canWrite)
        return;

      const existing = await strokeService.findStroke(socket.boardId, strokeId);
      const board = await Board.findById(socket.boardId);
      if (!canMutateStroke(board, existing, socket.user.userId)) return;

      socket.to(socket.boardId).emit("redo", { strokeId, stroke });

      try {
        await strokeService.restoreStroke(socket.boardId, strokeId);
      } catch (err) {
        console.error("Redo error:", err);
      }
    });

    socket.on("disconnect", () => {
      const leftRooms = removeSocketFromAllRooms(socket.id);
      if (leftRooms.length > 0 || socket.user) {
        console.log(`Socket disconnected: ${socket.id} (user: ${socket.user?.name || "guest"})`);
      }
      for (const { boardId, user } of leftRooms) {
        io.to(boardId).emit("user-left", { userId: user.userId });
        io.to(boardId).emit("room-users", getRoomUsers(boardId));
      }
      socket.boardId = null;
      socket.boardPermissions = null;
    });
  });

  return io;
}

module.exports = setupSocket;
 
// Reduced disconnect log spam 

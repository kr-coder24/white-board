const CROWDED_ROOM = 12;
const FLUSH_MS = 80;
const PEN_POINTS_PER_BATCH = 6;

function updatePreviewPresence(io, room, crowded) {
  const namespace = io.of("/");
  for (const id of namespace.adapter.rooms.get(room) || []) {
    const member = namespace.sockets.get(id);
    if (member) member.data.batchPreviews = crowded;
  }
}

function createPreviewDelivery(io) {
  const pending = new Map();
  const namespace = io.of("/");

  function flush(room) {
    const batch = pending.get(room);
    if (!batch) return;
    clearTimeout(batch.timer);
    pending.delete(room);
    const entries = [];
    for (const [id, entry] of batch.senders) {
      if (namespace.sockets.get(id)?.rooms.has(room)) {
        entries.push({ cursor: entry.cursor, moves: [...entry.moves.values()] });
      }
    }
    if (entries.length) io.to(room).volatile.emit("preview-batch", entries);
  }

  function setPresence(room, crowded) {
    if (!crowded) flush(room);
    updatePreviewPresence(io, room, crowded);
  }

  // Redis carries the presence flag between gateways, and the preview batch through the board room.
  io.on("preview-presence", setPresence);

  function entry(room, socketId) {
    if (!pending.has(room)) {
      pending.set(room, { timer: setTimeout(() => flush(room), FLUSH_MS), senders: new Map() });
    }
    const senders = pending.get(room).senders;
    if (!senders.has(socketId)) senders.set(socketId, { moves: new Map() });
    return senders.get(socketId);
  }

  return {
    setPresence(room, members, clustered) {
      const crowded = members.length >= CROWDED_ROOM && members.every((member) => member.data.previewBatch);
      setPresence(room, crowded);
      if (clustered) io.serverSideEmit("preview-presence", room, crowded);
    },
    cursor(room, socket, cursor) {
      if (socket.data.batchPreviews && !cursor.idle) entry(room, socket.id).cursor = cursor;
      else {
        flush(room);
        socket.to(room).emit("cursor-move", cursor);
      }
    },
    move(room, socket, move, cursor, type) {
      if (!socket.data.batchPreviews) {
        socket.to(room).volatile.emit("stroke-move", move);
        return;
      }
      const sender = entry(room, socket.id);
      sender.cursor = cursor;
      const points = sender.moves.get(move.strokeId)?.points || [];
      if (type === "pen") {
        // Retain the earlier samples and always include the exact latest point.
        points[Math.min(points.length, PEN_POINTS_PER_BATCH - 1)] = move.point;
      }
      sender.moves.set(move.strokeId, { ...move, ...(points.length && { points }) });
    },
    cancel(room, socketId, strokeId) {
      pending.get(room)?.senders.get(socketId)?.moves.delete(strokeId);
    },
    leave(room, socketId) {
      pending.get(room)?.senders.delete(socketId);
    },
  };
}

module.exports = { createPreviewDelivery };

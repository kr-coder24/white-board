// Tracks active users in each board room
const rooms = new Map(); // boardId → Map<socketId, { userId, name, color }>

function joinRoom(boardId, socketId, userInfo) {
  if (!rooms.has(boardId)) {
    rooms.set(boardId, new Map());
  }
  rooms.get(boardId).set(socketId, userInfo);
}

function leaveRoom(boardId, socketId) {
  if (rooms.has(boardId)) {
    rooms.get(boardId).delete(socketId);
    if (rooms.get(boardId).size === 0) {
      rooms.delete(boardId);
    }
  }
}

function getRoomUsers(boardId) {
  if (!rooms.has(boardId)) return [];
  const users = [];
  const seen = new Set();
  for (const [, user] of rooms.get(boardId)) {
    // Dedupe by userId (user might have multiple tabs)
    if (!seen.has(user.userId)) {
      seen.add(user.userId);
      users.push(user);
    }
  }
  return users;
}

function removeSocketFromAllRooms(socketId) {
  const leftRooms = [];
  for (const [boardId, members] of rooms) {
    if (members.has(socketId)) {
      const user = members.get(socketId);
      members.delete(socketId);
      if (members.size === 0) {
        rooms.delete(boardId);
      }
      leftRooms.push({ boardId, user });
    }
  }
  return leftRooms;
}

module.exports = {
  joinRoom,
  leaveRoom,
  getRoomUsers,
  removeSocketFromAllRooms,
};

function createBoardQueue() {
  const boards = new Map();
  return (boardId, task) => {
    const previous = boards.get(boardId) || Promise.resolve();
    const current = previous.then(task, task);
    boards.set(boardId, current);
    return current.finally(() => {
      if (boards.get(boardId) === current) boards.delete(boardId);
    });
  };
}

module.exports = { createBoardQueue, runBoardTask: createBoardQueue() };

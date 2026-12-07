const DATABASE = "whiteboard-offline-edits";
const STORE = "operations";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      store.createIndex("board", "scope");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Offline edit storage is blocked"));
  });
}

export function openOfflineEdits(userId, boardId, shareId) {
  const scope = [userId, boardId, shareId || ""];
  const database = openDatabase();

  async function run(mode, query) {
    const db = await database;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = query(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error || new Error("Offline edit transaction aborted"));
    });
  }

  return {
    async load() {
      const saved = await run("readonly", (store) => store.index("board").getAll(scope));
      const expiresBefore = Date.now() - MAX_AGE;
      const expired = saved.filter(({ createdAt }) => createdAt < expiresBefore);
      if (expired.length) await run("readwrite", (store) => { for (const { id } of expired) store.delete(id); });
      return saved.filter(({ createdAt }) => createdAt >= expiresBefore).map(({ id, operation }) => ({ ...operation, draftId: id }));
    },
    put(operation) {
      return run("readwrite", (store) => store.add({ scope, operation, createdAt: Date.now() }));
    },
    remove(id) {
      return run("readwrite", (store) => store.delete(id));
    },
    close() {
      database.then((db) => db.close()).catch(() => {});
    },
  };
}

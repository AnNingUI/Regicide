const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.REGICIDE_DB_PATH || path.join(__dirname, 'regicide.sqlite');

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS rooms (
    room_id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    state_json TEXT,
    updated_at INTEGER NOT NULL
  );
`);

const selectRoomStmt = db.prepare(
  `SELECT room_id, version, state_json
   FROM rooms
   WHERE room_id = ?`,
);

const upsertRoomStmt = db.prepare(
  `INSERT INTO rooms (room_id, version, state_json, updated_at)
   VALUES (?, ?, ?, ?)
   ON CONFLICT(room_id) DO UPDATE SET
     version = excluded.version,
     state_json = excluded.state_json,
     updated_at = excluded.updated_at`,
);

function loadRoomSnapshot(roomId) {
  const row = selectRoomStmt.get(roomId);
  if (!row) {
    return null;
  }

  if (typeof row.state_json !== 'string' || row.state_json.length === 0) {
    return {
      version: Number(row.version) || 0,
      state: null,
    };
  }

  try {
    return {
      version: Number(row.version) || 0,
      state: JSON.parse(row.state_json),
    };
  } catch {
    return null;
  }
}

function saveRoomSnapshot(roomId, version, state) {
  const now = Date.now();
  const stateJson = state ? JSON.stringify(state) : null;
  upsertRoomStmt.run(roomId, version, stateJson, now);
}

function closePersistence() {
  db.close();
}

module.exports = {
  loadRoomSnapshot,
  saveRoomSnapshot,
  closePersistence,
};

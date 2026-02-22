/* eslint-disable no-console */
const http = require('http');
const crypto = require('crypto');
const { createGameState, applyGameAction } = require('./game-engine');
const { loadRoomSnapshot, saveRoomSnapshot, closePersistence } = require('./persistence');

const PORT = Number(process.env.PORT || 8080);
const HEARTBEAT_MS = 20000;
const TIMEOUT_MS = 60000;

const clients = new Map();
const rooms = new Map();

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, service: 'regicide-ws-server' }));
});

server.on('upgrade', (req, socket) => {
  if (req.headers.upgrade?.toLowerCase() !== 'websocket') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string') {
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  const responseHeaders = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`,
    '\r\n',
  ];
  socket.write(responseHeaders.join('\r\n'));

  const clientId = crypto.randomUUID();
  const client = {
    id: clientId,
    name: `Guest-${clientId.slice(0, 4)}`,
    socket,
    roomId: null,
    buffer: Buffer.alloc(0),
    lastSeenAt: Date.now(),
  };
  clients.set(clientId, client);

  socket.on('data', (chunk) => {
    handleSocketData(client, chunk);
  });
  socket.on('close', () => {
    handleDisconnect(client.id);
  });
  socket.on('error', () => {
    handleDisconnect(client.id);
  });
});

server.listen(PORT, () => {
  console.log(`Regicide WebSocket server listening on ws://localhost:${PORT}`);
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

setInterval(() => {
  const now = Date.now();
  for (const client of clients.values()) {
    if (now - client.lastSeenAt > TIMEOUT_MS) {
      safeClose(client.socket);
      continue;
    }
    send(client, { type: 'pong' });
  }
}, HEARTBEAT_MS);

function handleSocketData(client, chunk) {
  client.lastSeenAt = Date.now();
  client.buffer = Buffer.concat([client.buffer, chunk]);

  while (true) {
    const frame = decodeFrame(client.buffer);
    if (frame === null) {
      break;
    }
    client.buffer = client.buffer.subarray(frame.nextOffset);

    if (frame.opcode === 0x8) {
      safeClose(client.socket);
      return;
    }
    if (frame.opcode === 0x9) {
      client.socket.write(encodeFrame(frame.payload, 0xA));
      continue;
    }
    if (frame.opcode !== 0x1) {
      continue;
    }

    let message;
    try {
      message = JSON.parse(frame.payload.toString('utf8'));
    } catch {
      send(client, { type: 'error', message: 'Invalid JSON message.' });
      continue;
    }
    handleClientMessage(client, message);
  }
}

function handleClientMessage(client, message) {
  if (!message || typeof message !== 'object') {
    send(client, { type: 'error', message: 'Invalid message shape.' });
    return;
  }

  const type = message.type;
  if (type === 'hello') {
    const roomId = sanitizeRoomId(message.roomId);
    const name = sanitizeName(message.name);
    if (roomId.length === 0) {
      send(client, { type: 'error', message: 'roomId is required.' });
      return;
    }
    joinRoom(client, roomId, name);
    return;
  }

  if (type === 'start_game') {
    const room = getClientRoom(client);
    if (room === null) {
      send(client, { type: 'error', message: 'Not in a room.' });
      return;
    }
    if (room.hostId !== client.id) {
      send(client, { type: 'error', message: 'Only host can start the game.' });
      return;
    }

    const names = room.memberIds.slice(0, 4).map((id) => clients.get(id)?.name ?? 'Unknown');
    const playerCount = Math.max(1, Math.min(4, names.length));
    room.state = createGameState(playerCount, names);
    room.version += 1;
    saveRoomSnapshot(room.id, room.version, room.state);
    broadcastState(room, client.id, { type: 'start_game' });
    return;
  }

  if (type === 'action') {
    const room = getClientRoom(client);
    if (room === null || room.state === null) {
      send(client, { type: 'error', message: 'Game not started.' });
      return;
    }
    const seat = room.memberIds.indexOf(client.id);
    if (seat < 0) {
      send(client, { type: 'error', message: 'Not seated in room.' });
      return;
    }

    const action = message.action ?? null;
    if (!action || typeof action !== 'object') {
      send(client, { type: 'error', message: 'Invalid action payload.' });
      return;
    }
    if (action.type === 'new_game') {
      send(client, { type: 'error', message: 'Use start_game instead.' });
      return;
    }

    if (seat !== room.state.activePlayerIndex) {
      send(client, { type: 'error', message: 'Not your turn.' });
      return;
    }

    const before = JSON.stringify(room.state);
    applyGameAction(room.state, action);
    const after = JSON.stringify(room.state);
    if (before !== after) {
      room.version += 1;
      saveRoomSnapshot(room.id, room.version, room.state);
      broadcastState(room, client.id, action);
    } else {
      send(client, { type: 'error', message: 'Action had no effect.' });
    }
    return;
  }

  if (type === 'chat') {
    const room = getClientRoom(client);
    if (room === null) {
      return;
    }
    const text = sanitizeChat(message.text);
    if (!text) {
      return;
    }
    broadcastRoom(room, {
      type: 'chat',
      fromName: client.name,
      text,
      at: Date.now(),
    });
    return;
  }

  if (type === 'ping') {
    send(client, { type: 'pong' });
  }
}

function broadcastState(room, by, action) {
  for (const memberId of room.memberIds) {
    const member = clients.get(memberId);
    if (!member) {
      continue;
    }
    send(member, {
      type: 'state_sync',
      state: createClientStateView(room, member.id),
      by,
      version: room.version,
      action,
    });
  }
}

function joinRoom(client, roomId, name) {
  leaveRoom(client);

  let room = rooms.get(roomId);
  if (!room) {
    const snapshot = loadRoomSnapshot(roomId);
    room = {
      id: roomId,
      hostId: null,
      memberIds: [],
      state: snapshot?.state ?? null,
      version: snapshot?.version ?? 0,
    };
    rooms.set(roomId, room);
  }

  client.roomId = roomId;
  client.name = name || client.name;
  room.memberIds.push(client.id);
  if (room.hostId === null) {
    room.hostId = client.id;
  }

  send(client, {
    type: 'welcome',
    roomId: room.id,
    clientId: client.id,
    hostId: room.hostId,
    members: room.memberIds.map((id) => ({
      clientId: id,
      name: clients.get(id)?.name ?? 'Unknown',
    })),
    state: createClientStateView(room, client.id),
    version: room.version,
  });

  broadcastRoomUpdate(room);
}

function leaveRoom(client) {
  if (!client.roomId) {
    return;
  }
  const room = rooms.get(client.roomId);
  client.roomId = null;
  if (!room) {
    return;
  }

  room.memberIds = room.memberIds.filter((id) => id !== client.id);
  if (room.hostId === client.id) {
    room.hostId = room.memberIds[0] ?? null;
  }

  if (room.memberIds.length === 0) {
    rooms.delete(room.id);
    return;
  }

  broadcastRoomUpdate(room);
}

function handleDisconnect(clientId) {
  const client = clients.get(clientId);
  if (!client) {
    return;
  }
  leaveRoom(client);
  clients.delete(clientId);
}

function getClientRoom(client) {
  if (!client.roomId) {
    return null;
  }
  return rooms.get(client.roomId) || null;
}

function broadcastRoom(room, payload) {
  for (const memberId of room.memberIds) {
    const member = clients.get(memberId);
    if (!member) {
      continue;
    }
    send(member, payload);
  }
}

function broadcastRoomUpdate(room) {
  const members = room.memberIds.map((id) => ({
    clientId: id,
    name: clients.get(id)?.name ?? 'Unknown',
  }));
  for (const memberId of room.memberIds) {
    const member = clients.get(memberId);
    if (!member) {
      continue;
    }
    send(member, {
      type: 'room_update',
      roomId: room.id,
      hostId: room.hostId,
      members,
      state: createClientStateView(room, member.id),
      version: room.version,
    });
  }
}

function createClientStateView(room, viewerClientId) {
  if (room.state === null) {
    return null;
  }
  const view = structuredClone(room.state);
  const viewerSeat = room.memberIds.indexOf(viewerClientId);
  if (viewerSeat < 0) {
    return view;
  }

  for (let i = 0; i < view.players.length; i += 1) {
    if (i === viewerSeat) {
      continue;
    }
    const hiddenCount = view.players[i].hand.length;
    view.players[i].hand = Array.from({ length: hiddenCount }, (_, idx) => ({
      id: `hidden_${i}_${idx}`,
      suit: 'joker',
      rank: 'Joker',
      fromBoss: false,
      hidden: true,
    }));
  }
  return view;
}

function send(client, payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8');
  client.socket.write(encodeFrame(data, 0x1));
}

function safeClose(socket) {
  try {
    socket.end();
    socket.destroy();
  } catch {
    // ignore
  }
}

function sanitizeRoomId(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, 64).replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeName(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, 24) || '';
}

function sanitizeChat(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().slice(0, 240);
}

function encodeFrame(payload, opcode) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '', 'utf8');
  const length = data.length;

  let header;
  if (length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  return Buffer.concat([header, data]);
}

function decodeFrame(buffer) {
  if (buffer.length < 2) {
    return null;
  }
  const firstByte = buffer[0];
  const secondByte = buffer[1];
  const opcode = firstByte & 0x0f;
  const masked = (secondByte & 0x80) !== 0;
  let payloadLength = secondByte & 0x7f;
  let offset = 2;

  if (payloadLength === 126) {
    if (buffer.length < offset + 2) {
      return null;
    }
    payloadLength = buffer.readUInt16BE(offset);
    offset += 2;
  } else if (payloadLength === 127) {
    if (buffer.length < offset + 8) {
      return null;
    }
    const lengthBig = buffer.readBigUInt64BE(offset);
    if (lengthBig > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('Frame too large.');
    }
    payloadLength = Number(lengthBig);
    offset += 8;
  }

  let mask;
  if (masked) {
    if (buffer.length < offset + 4) {
      return null;
    }
    mask = buffer.subarray(offset, offset + 4);
    offset += 4;
  }

  if (buffer.length < offset + payloadLength) {
    return null;
  }

  let payload = buffer.subarray(offset, offset + payloadLength);
  if (masked && mask) {
    payload = Buffer.from(payload);
    for (let i = 0; i < payload.length; i += 1) {
      payload[i] ^= mask[i % 4];
    }
  }

  return {
    opcode,
    payload,
    nextOffset: offset + payloadLength,
  };
}

function shutdown() {
  try {
    closePersistence();
  } catch {
    // ignore
  }
  process.exit(0);
}

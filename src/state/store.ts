import {
  computed,
  effect,
  endBatch,
  signal,
  startBatch,
} from "alien-signals";
import { applyGameAction, createGameState, describeCard } from "../game/local-engine";
import { createWsClient } from "../net/ws-client";
import {
  buildRoomShareUrl,
  createHashRouter,
  sanitizeRoomId,
} from "../router/hash-router";
import type {
  AppMode,
  ChatMessage,
  GameAction,
  GameState,
  JesterEffect,
  RoomMember,
  RouteState,
  ServerMessage,
} from "../types/game";

type WritableSignal<T> = {
  (): T;
  (value: T): void;
};

interface OnlineState {
  connected: boolean;
  connecting: boolean;
  reconnectAttempt: number;
  wsUrl: string;
  roomId: string;
  nickname: string;
  clientId: string | null;
  hostId: string | null;
  members: RoomMember[];
  chatLogs: ChatMessage[];
  systemLogs: string[];
  version: number;
}

interface FxHit {
  tick: number;
  damage: number;
}

interface AppStore {
  route: WritableSignal<RouteState>;
  mode: () => AppMode;
  gameStatus: WritableSignal<GameState["status"]>;
  gamePhase: WritableSignal<GameState["phase"]>;
  players: WritableSignal<GameState["players"]>;
  activePlayerIndex: WritableSignal<number>;
  forcedNextPlayerIndex: WritableSignal<number | null>;
  bossDeck: WritableSignal<GameState["bossDeck"]>;
  currentBoss: WritableSignal<GameState["currentBoss"]>;
  drawPile: WritableSignal<GameState["drawPile"]>;
  discardPile: WritableSignal<GameState["discardPile"]>;
  selectedCardIds: WritableSignal<string[]>;
  turnPlayedCards: WritableSignal<GameState["turnPlayedCards"]>;
  requiredDefense: WritableSignal<number>;
  counterattackPrevented: WritableSignal<boolean>;
  logs: WritableSignal<string[]>;
  online: WritableSignal<OnlineState>;
  playFxTick: WritableSignal<number>;
  hitFx: WritableSignal<FxHit>;
  finishFxTick: WritableSignal<number>;
  jesterFxTick: WritableSignal<number>;
  battleState: () => GameState;
  activePlayerSeat: () => number;
  canAct: () => boolean;
  isHost: () => boolean;
  onlineShareUrl: () => string;
  roomOverflowCount: () => number;
  roomPhaseLabel: () => string;
  maxRoomSize: number;
  goHome: () => void;
  goSingle: () => void;
  goOnlineLobby: () => void;
  setRoomId: (roomId: string) => void;
  setNickname: (nickname: string) => void;
  setWsUrl: (url: string) => void;
  connectOnline: () => void;
  disconnectOnline: (reason?: string) => void;
  startLocalGame: (playerCount?: number) => void;
  startOnlineGame: () => void;
  toggleCard: (cardId: string) => void;
  clearSelection: () => void;
  playSelected: () => void;
  confirmDefense: () => void;
  chooseJester: (effect: JesterEffect, nextPlayerIndex?: number) => void;
  sendChat: (text: string) => void;
  copyShareLink: () => Promise<boolean>;
}

const DEFAULT_ROOM = `room-${Math.random().toString(36).slice(2, 8)}`;
const DEFAULT_NICK = `P${Math.floor(Math.random() * 900 + 100)}`;
const MAX_ROOM_SIZE = 4;
const MAX_RECONNECT_ATTEMPTS = 6;

const router = createHashRouter();

const initialGame = createGameState(1, ["You"]);

const route = signal<RouteState>(router.getCurrentRoute()) as WritableSignal<RouteState>;
const gameStatus = signal<GameState["status"]>(initialGame.status) as WritableSignal<
  GameState["status"]
>;
const gamePhase = signal<GameState["phase"]>(initialGame.phase) as WritableSignal<GameState["phase"]>;
const players = signal<GameState["players"]>(initialGame.players) as WritableSignal<GameState["players"]>;
const activePlayerIndex = signal<number>(initialGame.activePlayerIndex) as WritableSignal<number>;
const forcedNextPlayerIndex = signal<number | null>(
  initialGame.forcedNextPlayerIndex,
) as WritableSignal<number | null>;
const bossDeck = signal<GameState["bossDeck"]>(initialGame.bossDeck) as WritableSignal<
  GameState["bossDeck"]
>;
const currentBoss = signal<GameState["currentBoss"]>(initialGame.currentBoss) as WritableSignal<
  GameState["currentBoss"]
>;
const drawPile = signal<GameState["drawPile"]>(initialGame.drawPile) as WritableSignal<
  GameState["drawPile"]
>;
const discardPile = signal<GameState["discardPile"]>(initialGame.discardPile) as WritableSignal<
  GameState["discardPile"]
>;
const selectedCardIds = signal<string[]>(initialGame.selectedCardIds) as WritableSignal<string[]>;
const turnPlayedCards = signal<GameState["turnPlayedCards"]>(
  initialGame.turnPlayedCards,
) as WritableSignal<GameState["turnPlayedCards"]>;
const requiredDefense = signal<number>(initialGame.requiredDefense) as WritableSignal<number>;
const counterattackPrevented = signal<boolean>(
  initialGame.counterattackPrevented,
) as WritableSignal<boolean>;
const logs = signal<string[]>(initialGame.logs) as WritableSignal<string[]>;

const online = signal<OnlineState>({
  connected: false,
  connecting: false,
  reconnectAttempt: 0,
  wsUrl: "ws://localhost:8080",
  roomId: route().roomId ?? DEFAULT_ROOM,
  nickname: DEFAULT_NICK,
  clientId: null,
  hostId: null,
  members: [],
  chatLogs: [],
  systemLogs: [],
  version: 0,
}) as WritableSignal<OnlineState>;

const playFxTick = signal<number>(0) as WritableSignal<number>;
const hitFx = signal<FxHit>({ tick: 0, damage: 0 }) as WritableSignal<FxHit>;
const finishFxTick = signal<number>(0) as WritableSignal<number>;
const jesterFxTick = signal<number>(0) as WritableSignal<number>;

const mode = computed<AppMode>(() => route().mode);

const battleState = computed<GameState>(() => ({
  status: gameStatus(),
  phase: gamePhase(),
  playerCount: players().length,
  players: players(),
  activePlayerIndex: activePlayerIndex(),
  forcedNextPlayerIndex: forcedNextPlayerIndex(),
  bossDeck: bossDeck(),
  currentBoss: currentBoss(),
  drawPile: drawPile(),
  discardPile: discardPile(),
  selectedCardIds: selectedCardIds(),
  turnPlayedCards: turnPlayedCards(),
  requiredDefense: requiredDefense(),
  counterattackPrevented: counterattackPrevented(),
  logs: logs(),
}));

const activePlayerSeat = computed<number>(() => {
  const net = online();
  if (!net.connected || net.clientId === null) {
    return 0;
  }
  return net.members.findIndex((member) => member.clientId === net.clientId);
});

const isHost = computed<boolean>(() => {
  const net = online();
  return net.connected && net.clientId !== null && net.clientId === net.hostId;
});

const canAct = computed<boolean>(() => {
  if (gameStatus() !== "in_progress") {
    return false;
  }
  if (mode() !== "online") {
    return true;
  }
  const net = online();
  if (!net.connected) {
    return false;
  }
  const seat = activePlayerSeat();
  return seat >= 0 && seat === activePlayerIndex();
});

const onlineShareUrl = computed<string>(() => buildRoomShareUrl(online().roomId));
const roomOverflowCount = computed<number>(() =>
  Math.max(0, online().members.length - MAX_ROOM_SIZE),
);
const roomPhaseLabel = computed<string>(() => {
  if (!online().connected) {
    return online().connecting ? "connecting" : "offline";
  }
  if (gameStatus() === "in_progress") {
    return "in_battle";
  }
  if (gameStatus() === "won") {
    return "victory";
  }
  if (gameStatus() === "lost") {
    return "defeat";
  }
  return "waiting";
});

let pingTimer: number | undefined;
let reconnectTimer: number | undefined;
let previousMode: AppMode = route().mode;
let manualDisconnectRequested = false;
let lastCapacityNoticeKey = "";

const wsClient = createWsClient({
  onOpen: () => {
    const wasReconnectAttempt = online().reconnectAttempt;
    clearReconnectTimer();
    manualDisconnectRequested = false;
    patchOnline((state) => ({
      ...state,
      connected: true,
      connecting: false,
      reconnectAttempt: 0,
    }));
    if (wasReconnectAttempt > 0) {
      pushSystemLogBi("重连成功。", "Reconnected successfully.");
    }
    wsClient.send({
      type: "hello",
      roomId: online().roomId,
      name: online().nickname,
    });
    startPing();
  },
  onClose: () => {
    if (manualDisconnectRequested) {
      return;
    }
    stopPing();
    patchOnline((state) => ({
      ...state,
      connected: false,
      connecting: false,
      clientId: null,
      hostId: null,
      members: [],
    }));
    pushSystemLogBi("连接已关闭。", "Connection closed.");
    if (mode() === "online") {
      scheduleReconnect(bilingual("连接已关闭。", "Connection closed."));
    }
  },
  onError: () => {
    pushSystemLogBi("Socket 发生错误。", "Socket error.");
  },
  onMalformedMessage: () => {
    pushSystemLogBi("服务器消息格式错误。", "Malformed server message.");
  },
  onMessage: (message) => {
    handleServerMessage(message);
  },
});

router.subscribe((nextRoute) => {
  route(nextRoute);
});

effect(() => {
  const r = route();
  if (r.mode === "online" && r.roomId && r.roomId !== online().roomId) {
    patchOnline((state) => ({ ...state, roomId: r.roomId! }));
  }
});

effect(() => {
  if (mode() === "single" && online().connected) {
    disconnectOnline(bilingual("已从联机房间断开。", "Disconnected from online room."));
  }
});

effect(() => {
  const currentMode = mode();
  if (currentMode === "single" && previousMode !== "single") {
    startLocalGame(1);
  }
  previousMode = currentMode;
});

function patchOnline(update: (state: OnlineState) => OnlineState): void {
  online(update(online()));
}

function snapshotState(): GameState {
  return structuredClone(battleState());
}

function syncState(nextState: GameState): void {
  startBatch();
  try {
    gameStatus(nextState.status);
    gamePhase(nextState.phase);
    players(nextState.players);
    activePlayerIndex(nextState.activePlayerIndex);
    forcedNextPlayerIndex(nextState.forcedNextPlayerIndex);
    bossDeck(nextState.bossDeck);
    currentBoss(nextState.currentBoss);
    drawPile(nextState.drawPile);
    discardPile(nextState.discardPile);
    selectedCardIds(nextState.selectedCardIds);
    turnPlayedCards(nextState.turnPlayedCards);
    requiredDefense(nextState.requiredDefense);
    counterattackPrevented(nextState.counterattackPrevented);
    logs(nextState.logs);
  } finally {
    endBatch();
  }
}

function emitFx(prevState: GameState, nextState: GameState, action: GameAction | string): void {
  if (action === "play_selected" || action === "choose_jester") {
    playFxTick(playFxTick() + 1);
  }

  const prevBoss = prevState.currentBoss;
  const nextBoss = nextState.currentBoss;
  if (prevBoss !== null) {
    const damage =
      nextBoss !== null && prevBoss.card.id === nextBoss.card.id
        ? Math.max(0, prevBoss.hp - nextBoss.hp)
        : Math.max(0, prevBoss.hp);
    if (damage > 0) {
      hitFx({
        tick: hitFx().tick + 1,
        damage,
      });
    }
    if (nextBoss === null || nextBoss.card.id !== prevBoss.card.id) {
      finishFxTick(finishFxTick() + 1);
    }
  }

  if (action === "choose_jester") {
    jesterFxTick(jesterFxTick() + 1);
  }
}

function dispatchAction(action: GameAction): void {
  if (mode() === "online" && online().connected) {
    wsClient.send({
      type: "action",
      action,
    });
    return;
  }
  const prevState = snapshotState();
  const nextState = structuredClone(prevState);
  applyGameAction(nextState, action);
  syncState(nextState);
  emitFx(prevState, nextState, action.type);
}

function handleServerMessage(message: ServerMessage): void {
  if (message.type === "pong") {
    return;
  }
  if (message.type === "error") {
    pushSystemLog(bilingual(`服务器错误：${message.message}`, `Server error: ${message.message}`));
    return;
  }
  if (message.type === "chat") {
    patchOnline((state) => {
      const nextChat = [...state.chatLogs, message];
      return {
        ...state,
        chatLogs: nextChat.slice(-64),
      };
    });
    return;
  }

  if (message.type === "welcome" || message.type === "room_update") {
    const previous = online();
    const prevHostId = previous.hostId;
    patchOnline((state) => ({
      ...state,
      connected: true,
      connecting: false,
      reconnectAttempt: 0,
      clientId: message.type === "welcome" ? message.clientId : state.clientId,
      hostId: message.hostId,
      members: message.members,
      roomId: message.roomId,
      version: message.version,
    }));
    pushSystemLog(
      message.type === "welcome"
        ? bilingual(`已加入房间 ${message.roomId}。`, `Joined room ${message.roomId}.`)
        : bilingual("房间成员已更新。", "Room members updated."),
    );
    if (
      prevHostId !== null &&
      message.hostId !== null &&
      prevHostId !== message.hostId
    ) {
      const nextHost = message.members.find((m) => m.clientId === message.hostId)?.name ?? "Unknown";
      pushSystemLog(
        bilingual(`房主已转移至 ${nextHost}。`, `Host migrated to ${nextHost}.`),
      );
    }
    const capacityKey = `${message.roomId}:${message.members.length}`;
    if (capacityKey !== lastCapacityNoticeKey) {
      lastCapacityNoticeKey = capacityKey;
      if (message.members.length === MAX_ROOM_SIZE) {
        pushSystemLog(
          bilingual(
            `房间已满（${MAX_ROOM_SIZE}/${MAX_ROOM_SIZE}）。`,
            `Room is full (${MAX_ROOM_SIZE}/${MAX_ROOM_SIZE}).`,
          ),
        );
      } else if (message.members.length > MAX_ROOM_SIZE) {
        pushSystemLog(
          bilingual(
            `房间超员（${message.members.length}/${MAX_ROOM_SIZE}），超出玩家将进入排队。`,
            `Room over capacity (${message.members.length}/${MAX_ROOM_SIZE}). Extra players are queue-only.`,
          ),
        );
      }
    }
    if (message.state !== null) {
      syncState(message.state);
    }
    return;
  }

  if (message.type === "state_sync") {
    const prevState = snapshotState();
    syncState(message.state);
    patchOnline((state) => ({ ...state, version: message.version }));
    emitFx(prevState, message.state, message.action?.type ?? "sync");
    return;
  }
}

function pushSystemLog(text: string): void {
  patchOnline((state) => {
    const next = [...state.systemLogs, text];
    return {
      ...state,
      systemLogs: next.slice(-80),
    };
  });
}

function startPing(): void {
  stopPing();
  pingTimer = window.setInterval(() => {
    wsClient.send({ type: "ping" });
  }, 20_000);
}

function stopPing(): void {
  if (pingTimer !== undefined) {
    window.clearInterval(pingTimer);
    pingTimer = undefined;
  }
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== undefined) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  }
}

function scheduleReconnect(cause: string): void {
  clearReconnectTimer();
  const nextAttempt = online().reconnectAttempt + 1;
  if (nextAttempt > MAX_RECONNECT_ATTEMPTS) {
    pushSystemLog(
      bilingual(
        `重连已中止：超过 ${MAX_RECONNECT_ATTEMPTS} 次尝试（${cause}）。`,
        `Reconnect aborted after ${MAX_RECONNECT_ATTEMPTS} attempts (${cause}).`,
      ),
    );
    patchOnline((state) => ({
      ...state,
      connecting: false,
    }));
    return;
  }
  const delayMs = Math.min(8_000, 600 * 2 ** (nextAttempt - 1));
  patchOnline((state) => ({
    ...state,
    connecting: true,
    reconnectAttempt: nextAttempt,
  }));
  pushSystemLog(
    bilingual(
      `${(delayMs / 1000).toFixed(1)} 秒后重连（第 ${nextAttempt}/${MAX_RECONNECT_ATTEMPTS} 次）。`,
      `Reconnecting in ${(delayMs / 1000).toFixed(1)}s (attempt ${nextAttempt}/${MAX_RECONNECT_ATTEMPTS}).`,
    ),
  );
  reconnectTimer = window.setTimeout(() => {
    wsClient.connect(online().wsUrl);
  }, delayMs);
}

function goHome(): void {
  router.navigate("menu");
}

function goSingle(): void {
  router.navigate("single");
  startLocalGame(1);
}

function goOnlineLobby(): void {
  if (online().roomId.trim().length === 0) {
    setRoomId(DEFAULT_ROOM);
  }
  router.navigate("online", online().roomId);
}

function setRoomId(roomId: string): void {
  const safeRoomId = sanitizeRoomId(roomId || DEFAULT_ROOM) || DEFAULT_ROOM;
  patchOnline((state) => ({ ...state, roomId: safeRoomId }));
  if (mode() === "online") {
    router.navigate("online", safeRoomId);
  }
}

function setNickname(nickname: string): void {
  const trimmed = nickname.trim().slice(0, 24);
  patchOnline((state) => ({ ...state, nickname: trimmed || DEFAULT_NICK }));
}

function setWsUrl(url: string): void {
  const nextUrl = url.trim();
  patchOnline((state) => ({ ...state, wsUrl: nextUrl || "ws://localhost:8080" }));
}

function connectOnline(): void {
  manualDisconnectRequested = false;
  clearReconnectTimer();
  const net = online();
  if (net.connected || net.connecting) {
    return;
  }
  patchOnline((state) => ({
    ...state,
    connecting: true,
    systemLogs: [
      ...state.systemLogs,
      bilingual(
        `正在连接 ${state.wsUrl} / ${state.roomId}...`,
        `Connecting ${state.wsUrl} / ${state.roomId}...`,
      ),
    ].slice(-80),
  }));
  wsClient.connect(net.wsUrl);
}

function disconnectOnline(reason = bilingual("已断开连接。", "Disconnected.")): void {
  manualDisconnectRequested = true;
  clearReconnectTimer();
  stopPing();
  wsClient.disconnect();
  const finalReason = reason.includes(" / ") ? reason : bilingual("已断开连接。", reason);
  patchOnline((state) => ({
    ...state,
    connected: false,
    connecting: false,
    reconnectAttempt: 0,
    clientId: null,
    hostId: null,
    members: [],
    systemLogs: [...state.systemLogs, finalReason].slice(-80),
  }));
}

function startLocalGame(playerCount = 1): void {
  const count = Math.min(Math.max(Math.floor(playerCount), 1), 4);
  const names = Array.from({ length: count }, (_, idx) =>
    idx === 0 ? "You" : `Ally ${idx}`,
  );
  const nextState = createGameState(count, names);
  syncState(nextState);
}

function startOnlineGame(): void {
  if (!online().connected) {
    pushSystemLogBi("当前离线，无法开始联机游戏。", "You are offline.");
    return;
  }
  if (!isHost()) {
    pushSystemLogBi("只有房主可以开始游戏。", "Only host can start the game.");
    return;
  }
  wsClient.send({ type: "start_game" });
}

function toggleCard(cardId: string): void {
  dispatchAction({ type: "toggle_card", cardId });
}

function clearSelection(): void {
  dispatchAction({ type: "clear_selection" });
}

function playSelected(): void {
  const selected = selectedCardIds();
  if (selected.length > 0) {
    const activePlayer = players()[activePlayerIndex()];
    const played = activePlayer.hand.filter((card) => selected.includes(card.id));
    if (played.some((card) => card.rank === "Joker")) {
      jesterFxTick(jesterFxTick() + 1);
    }
    const summary = played.map((card) => describeCard(card)).join(" + ");
    if (summary.length > 0) {
      pushSystemLog(bilingual(`出牌意图：${summary}`, `Play intent: ${summary}`));
    }
  }
  dispatchAction({ type: "play_selected" });
}

function confirmDefense(): void {
  dispatchAction({ type: "confirm_defense" });
}

function chooseJester(effect: JesterEffect, nextPlayerIndex?: number): void {
  dispatchAction({
    type: "choose_jester",
    effect,
    nextPlayerIndex,
  });
}

function sendChat(text: string): void {
  const trimmed = text.trim().slice(0, 240);
  if (trimmed.length === 0) {
    return;
  }
  if (online().connected) {
    wsClient.send({
      type: "chat",
      text: trimmed,
    });
    return;
  }
  const localMessage: ChatMessage = {
    fromName: online().nickname,
    text: trimmed,
    at: Date.now(),
  };
  patchOnline((state) => ({
    ...state,
    chatLogs: [...state.chatLogs, localMessage].slice(-64),
  }));
}

async function copyShareLink(): Promise<boolean> {
  const link = onlineShareUrl();
  try {
    await navigator.clipboard.writeText(link);
    pushSystemLog(bilingual(`邀请链接已复制：${link}`, `Invite link copied: ${link}`));
    return true;
  } catch {
    pushSystemLog(bilingual(`复制失败，链接：${link}`, `Copy failed. Link: ${link}`));
    return false;
  }
}

function pushSystemLogBi(zh: string, en: string): void {
  pushSystemLog(bilingual(zh, en));
}

function bilingual(zh: string, en: string): string {
  return `${zh} / ${en}`;
}

export const store: AppStore = {
  route,
  mode,
  gameStatus,
  gamePhase,
  players,
  activePlayerIndex,
  forcedNextPlayerIndex,
  bossDeck,
  currentBoss,
  drawPile,
  discardPile,
  selectedCardIds,
  turnPlayedCards,
  requiredDefense,
  counterattackPrevented,
  logs,
  online,
  playFxTick,
  hitFx,
  finishFxTick,
  jesterFxTick,
  battleState,
  activePlayerSeat,
  canAct,
  isHost,
  onlineShareUrl,
  roomOverflowCount,
  roomPhaseLabel,
  maxRoomSize: MAX_ROOM_SIZE,
  goHome,
  goSingle,
  goOnlineLobby,
  setRoomId,
  setNickname,
  setWsUrl,
  connectOnline,
  disconnectOnline,
  startLocalGame,
  startOnlineGame,
  toggleCard,
  clearSelection,
  playSelected,
  confirmDefense,
  chooseJester,
  sendChat,
  copyShareLink,
};

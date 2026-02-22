import { computed, signal } from "alien-signals";

type WritableSignal<T> = {
  (): T;
  (value: T): void;
};

export type Locale = "zh-CN" | "en-US";

const EN_US = {
  "home.eyebrow": "Co-op Tactical Card Boss Rush",
  "home.copy":
    "12 bosses. One shared fate. Build lethal turns with suit combos and survive every counterattack.",
  "home.single": "Single Player",
  "home.online": "Create Online Room",
  "home.tip": "Tip: In multiplayer, you cannot inspect teammates' hand contents.",

  "battle.title": "Regicide Arena",
  "battle.subtitle": "Boss chain: K -> Q -> J x4 each, clear all to win.",

  "hud.status": "Status",
  "hud.phase": "Phase",
  "hud.turn": "Turn",
  "hud.draw": "Draw",
  "hud.discard": "Discard",
  "hud.bossLeft": "Boss Left",
  "hud.room": "Room",
  "hud.dash": "-",

  "battle.backHome": "Back Home",
  "battle.restartSingle": "Restart Single",
  "battle.controls": "Controls",
  "battle.controlsShort": "CTRL",
  "battle.close": "Close",
  "battle.controlsAria": "Open control panel",

  "online.title": "Online Room",
  "online.wsUrl": "WS URL",
  "online.roomId": "Room ID",
  "online.name": "Name",
  "online.connect": "Connect",
  "online.disconnect": "Disconnect",
  "online.startGame": "Start Game",
  "online.copyInvite": "Copy Invite Link",
  "online.membersUpdated": "Room members updated.",
  "online.offline": "Offline",
  "online.connecting": "Connecting...",
  "online.reconnecting": "Reconnecting (attempt {attempt})...",
  "online.connected": "Connected. Room {roomId} ({count} players)",

  "room.status": "Room Status",
  "room.phase": "Phase: {phase}",
  "room.capacity": "Capacity: {count}/{max}",
  "room.queue": "Queue ({count}): {names}",
  "room.hostTag": " [Host]",
  "room.youTag": " [You]",
  "room.seatFilled": "Seat {index}: {name}{host}{you}",
  "room.seatEmpty": "Seat {index}: Empty",

  "roomPhase.connecting": "Connecting",
  "roomPhase.offline": "Offline",
  "roomPhase.in_battle": "In Battle",
  "roomPhase.victory": "Victory",
  "roomPhase.defeat": "Defeat",
  "roomPhase.waiting": "Waiting",

  "chat.title": "Team Chat",
  "chat.placeholder": "Message and press Enter",
  "chat.send": "Send",

  "boss.title": "Current Boss",
  "boss.empty": "No active boss.",
  "boss.hp": "HP",
  "boss.atk": "ATK",
  "boss.imm": "IMM",
  "boss.immOff": "OFF",

  "drop.hint": "Drag selected cards here to cast.",

  "hands.title": "Hands",

  "action.title": "Action Console",
  "action.playSelected": "Play Selected",
  "action.clear": "Clear",
  "action.confirmDefense": "Confirm Defense",
  "action.hint.selectCards": "Select cards to act.",
  "action.hint.waitTurn": "Waiting for your turn.",
  "action.hint.selectedCount": "Selected cards: {count}",
  "action.hint.defenseRequired": "Defense required: {value}",

  "jester.title": "Jester Effect",
  "jester.remove": "Remove Immunity",
  "jester.prevent": "Prevent Counterattack",
  "jester.force": "Force {name}",

  "single.p1": "Single 1P",
  "single.p2": "Single 2P",
  "single.p3": "Single 3P",
  "single.p4": "Single 4P",

  "log.combat": "Combat Log",
  "log.system": "System",

  "panel.title": "Command Panel",
  "panel.quick": "Quick Controls",
  "panel.multiplayer": "Multiplayer",
  "panel.chat": "Chat",
  "panel.logs": "Logs",

  "sfx.on": "ON",
  "sfx.off": "OFF",
  "sfx.label": "SFX: {state}",

  "locale.toggle.zh-CN": "语言: 中文",
  "locale.toggle.en-US": "Language: EN",

  "state.in_progress": "IN PROGRESS",
  "state.won": "VICTORY",
  "state.lost": "DEFEAT",
  "phase.play": "PLAY",
  "phase.defense": "DEFENSE",
  "phase.choose_jester": "JESTER",

  "fx.bossFinish": "BOSS FINISH",

  "card.hiddenLabel": "Hidden Card",
  "card.faceDown": "Face Down",
  "card.converted": "CVT",
} as const;

type MessageKey = keyof typeof EN_US;

const ZH_CN: Record<MessageKey, string> = {
  "home.eyebrow": "合作战术卡牌首领战",
  "home.copy": "12 个首领，共同命运。通过花色联动打出爆发回合，扛住每次反击。",
  "home.single": "单人游戏",
  "home.online": "创建联机房间",
  "home.tip": "提示：多人模式下不能查看队友手牌内容。",

  "battle.title": "弑君者竞技场",
  "battle.subtitle": "首领链：K -> Q -> J，每种 4 张，全部清空即胜利。",

  "hud.status": "状态",
  "hud.phase": "阶段",
  "hud.turn": "回合",
  "hud.draw": "牌库",
  "hud.discard": "弃牌",
  "hud.bossLeft": "剩余首领",
  "hud.room": "房间",
  "hud.dash": "-",

  "battle.backHome": "返回首页",
  "battle.restartSingle": "重开单机",
  "battle.controls": "控制台",
  "battle.controlsShort": "控制",
  "battle.close": "关闭",
  "battle.controlsAria": "打开控制面板",

  "online.title": "联机房间",
  "online.wsUrl": "WS 地址",
  "online.roomId": "房间号",
  "online.name": "昵称",
  "online.connect": "连接",
  "online.disconnect": "断开",
  "online.startGame": "开始游戏",
  "online.copyInvite": "复制邀请链接",
  "online.membersUpdated": "房间成员已更新。",
  "online.offline": "离线",
  "online.connecting": "连接中...",
  "online.reconnecting": "重连中（第 {attempt} 次）...",
  "online.connected": "已连接。房间 {roomId}（{count} 人）",

  "room.status": "房间状态",
  "room.phase": "阶段：{phase}",
  "room.capacity": "容量：{count}/{max}",
  "room.queue": "排队（{count}）：{names}",
  "room.hostTag": " [房主]",
  "room.youTag": " [你]",
  "room.seatFilled": "{index} 号位：{name}{host}{you}",
  "room.seatEmpty": "{index} 号位：空位",

  "roomPhase.connecting": "连接中",
  "roomPhase.offline": "离线",
  "roomPhase.in_battle": "战斗中",
  "roomPhase.victory": "胜利",
  "roomPhase.defeat": "失败",
  "roomPhase.waiting": "等待中",

  "chat.title": "队伍聊天",
  "chat.placeholder": "输入消息并按 Enter 发送",
  "chat.send": "发送",

  "boss.title": "当前首领",
  "boss.empty": "暂无首领。",
  "boss.hp": "生命",
  "boss.atk": "攻击",
  "boss.imm": "免疫",
  "boss.immOff": "关闭",

  "drop.hint": "将选中卡牌拖拽到这里打出。",

  "hands.title": "手牌区",

  "action.title": "行动面板",
  "action.playSelected": "打出选中牌",
  "action.clear": "清除选择",
  "action.confirmDefense": "确认防御",
  "action.hint.selectCards": "选择卡牌以执行操作。",
  "action.hint.waitTurn": "等待你的回合。",
  "action.hint.selectedCount": "已选卡牌：{count}",
  "action.hint.defenseRequired": "所需防御：{value}",

  "jester.title": "小丑效果",
  "jester.remove": "移除免疫",
  "jester.prevent": "阻止反击",
  "jester.force": "指定 {name}",

  "single.p1": "单机 1 人",
  "single.p2": "单机 2 人",
  "single.p3": "单机 3 人",
  "single.p4": "单机 4 人",

  "log.combat": "战斗日志",
  "log.system": "系统日志",

  "panel.title": "控制面板",
  "panel.quick": "快捷控制",
  "panel.multiplayer": "联机",
  "panel.chat": "聊天",
  "panel.logs": "日志",

  "sfx.on": "开",
  "sfx.off": "关",
  "sfx.label": "音效：{state}",

  "locale.toggle.zh-CN": "语言：中文",
  "locale.toggle.en-US": "Language: EN",

  "state.in_progress": "进行中",
  "state.won": "胜利",
  "state.lost": "失败",
  "phase.play": "出牌",
  "phase.defense": "防御",
  "phase.choose_jester": "小丑选择",

  "fx.bossFinish": "首领击破",

  "card.hiddenLabel": "暗置卡牌",
  "card.faceDown": "背面朝上",
  "card.converted": "转化",
};

const STORAGE_KEY = "regicide.locale";
const FALLBACK_LOCALE: Locale = "zh-CN";

function loadLocale(): Locale {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === "zh-CN" || raw === "en-US") {
      return raw;
    }
  } catch {
    // Ignore storage errors.
  }
  return FALLBACK_LOCALE;
}

function saveLocale(value: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Ignore storage errors.
  }
}

const localeSignal = signal<Locale>(loadLocale()) as WritableSignal<Locale>;

const activeDict = computed<Record<MessageKey, string>>(() =>
  localeSignal() === "zh-CN" ? ZH_CN : EN_US,
);

export function locale(): Locale {
  return localeSignal();
}

export function setLocale(next: Locale): void {
  if (next === localeSignal()) {
    return;
  }
  localeSignal(next);
  saveLocale(next);
}

export function toggleLocale(): void {
  setLocale(localeSignal() === "zh-CN" ? "en-US" : "zh-CN");
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = activeDict()[key] ?? EN_US[key] ?? key;
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (_, k: string) => {
    const value = params[k];
    return value === undefined ? `{${k}}` : String(value);
  });
}

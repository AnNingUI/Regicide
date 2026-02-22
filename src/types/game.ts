export type Suit = "clubs" | "spades" | "diamonds" | "hearts" | "joker";

export type Rank =
  | "A"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "10"
  | "J"
  | "Q"
  | "K"
  | "Joker";

export type GameStatus = "in_progress" | "won" | "lost";
export type GamePhase = "play" | "defense" | "choose_jester";
export type AppMode = "menu" | "single" | "online";

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
  fromBoss: boolean;
  hidden?: boolean;
}

export interface PlayerState {
  id: number;
  name: string;
  handLimit: number;
  hand: Card[];
}

export interface BossState {
  card: Card;
  hp: number;
  maxHp: number;
  atk: number;
  baseAtk: number;
  immunityRemoved: boolean;
}

export interface GameState {
  status: GameStatus;
  phase: GamePhase;
  playerCount: number;
  players: PlayerState[];
  activePlayerIndex: number;
  forcedNextPlayerIndex: number | null;
  bossDeck: Card[];
  currentBoss: BossState | null;
  drawPile: Card[];
  discardPile: Card[];
  selectedCardIds: string[];
  turnPlayedCards: Card[];
  requiredDefense: number;
  counterattackPrevented: boolean;
  logs: string[];
}

export type JesterEffect =
  | "remove_immunity"
  | "prevent_counterattack"
  | "choose_next_player";

export type GameAction =
  | { type: "toggle_card"; cardId: string }
  | { type: "clear_selection" }
  | { type: "play_selected" }
  | { type: "confirm_defense" }
  | {
      type: "choose_jester";
      effect: JesterEffect;
      nextPlayerIndex?: number;
    };

export interface RoomMember {
  clientId: string;
  name: string;
}

export interface ChatMessage {
  fromName: string;
  text: string;
  at: number;
}

export type ClientMessage =
  | { type: "hello"; roomId: string; name: string }
  | { type: "start_game" }
  | { type: "action"; action: GameAction }
  | { type: "chat"; text: string }
  | { type: "ping" };

export type ServerMessage =
  | {
      type: "welcome";
      roomId: string;
      clientId: string;
      hostId: string | null;
      members: RoomMember[];
      state: GameState | null;
      version: number;
    }
  | {
      type: "room_update";
      roomId: string;
      hostId: string | null;
      members: RoomMember[];
      state: GameState | null;
      version: number;
    }
  | {
      type: "state_sync";
      state: GameState;
      by: string;
      version: number;
      action: GameAction | { type: "start_game" } | null;
    }
  | {
      type: "chat";
      fromName: string;
      text: string;
      at: number;
    }
  | {
      type: "error";
      message: string;
    }
  | {
      type: "pong";
    };

export interface RouteState {
  mode: AppMode;
  roomId?: string;
}


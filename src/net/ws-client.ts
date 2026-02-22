import type { ClientMessage, ServerMessage } from "../types/game";

export interface WsClientHandlers {
  onOpen?: () => void;
  onClose?: () => void;
  onError?: (error: Event) => void;
  onMessage?: (message: ServerMessage) => void;
  onMalformedMessage?: (payload: string) => void;
}

export interface WsClient {
  connect: (url: string) => void;
  disconnect: () => void;
  send: (payload: ClientMessage) => void;
  isConnected: () => boolean;
}

export function createWsClient(handlers: WsClientHandlers = {}): WsClient {
  let socket: WebSocket | null = null;

  const attachSocketHandlers = (ws: WebSocket): void => {
    ws.addEventListener("open", () => {
      handlers.onOpen?.();
    });
    ws.addEventListener("close", () => {
      if (socket === ws) {
        socket = null;
      }
      handlers.onClose?.();
    });
    ws.addEventListener("error", (error) => {
      handlers.onError?.(error);
    });
    ws.addEventListener("message", (event) => {
      const payload =
        typeof event.data === "string"
          ? event.data
          : event.data instanceof Blob
            ? ""
            : String(event.data);

      if (payload.length === 0) {
        handlers.onMalformedMessage?.("");
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(payload);
      } catch {
        handlers.onMalformedMessage?.(payload);
        return;
      }

      if (!isServerMessage(parsed)) {
        handlers.onMalformedMessage?.(payload);
        return;
      }
      handlers.onMessage?.(parsed);
    });
  };

  return {
    connect(url) {
      if (socket !== null) {
        socket.close();
      }
      socket = new WebSocket(url);
      attachSocketHandlers(socket);
    },
    disconnect() {
      if (socket !== null) {
        socket.close();
        socket = null;
      }
    },
    send(payload) {
      if (socket === null || socket.readyState !== WebSocket.OPEN) {
        return;
      }
      socket.send(JSON.stringify(payload));
    },
    isConnected() {
      return socket !== null && socket.readyState === WebSocket.OPEN;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isServerMessage(message: unknown): message is ServerMessage {
  if (!isRecord(message) || typeof message.type !== "string") {
    return false;
  }
  const type = message.type;
  return (
    type === "welcome" ||
    type === "room_update" ||
    type === "state_sync" ||
    type === "chat" ||
    type === "error" ||
    type === "pong"
  );
}


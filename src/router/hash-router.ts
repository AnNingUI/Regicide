import type { AppMode, RouteState } from "../types/game";

type RouteListener = (route: RouteState) => void;

export interface HashRouter {
  getCurrentRoute: () => RouteState;
  navigate: (mode: AppMode, roomId?: string) => void;
  subscribe: (listener: RouteListener) => () => void;
}

export function createHashRouter(): HashRouter {
  const listeners = new Set<RouteListener>();

  const notify = (): void => {
    const route = parseHashRoute(window.location.hash);
    for (const listener of listeners) {
      listener(route);
    }
  };

  window.addEventListener("hashchange", notify);

  return {
    getCurrentRoute: () => parseHashRoute(window.location.hash),
    navigate: (mode, roomId) => {
      window.location.hash = buildHash(mode, roomId);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function parseHashRoute(hash: string): RouteState {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  const [pathPart, queryPart = ""] = raw.split("?");

  if (pathPart === "/single" || pathPart === "single") {
    return { mode: "single" };
  }

  if (pathPart === "/online" || pathPart === "online") {
    const query = new URLSearchParams(queryPart);
    const roomId = sanitizeRoomId(query.get("room") ?? "");
    return {
      mode: "online",
      roomId: roomId.length > 0 ? roomId : undefined,
    };
  }

  return { mode: "menu" };
}

export function buildHash(mode: AppMode, roomId?: string): string {
  if (mode === "single") {
    return "#/single";
  }
  if (mode === "online") {
    const room = sanitizeRoomId(roomId ?? "");
    return room.length > 0 ? `#/online?room=${encodeURIComponent(room)}` : "#/online";
  }
  return "#/";
}

export function buildRoomShareUrl(roomId: string): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const safeRoomId = sanitizeRoomId(roomId);
  return `${base}#/online?room=${encodeURIComponent(safeRoomId)}`;
}

export function sanitizeRoomId(value: string): string {
  return value.trim().slice(0, 64).replace(/[^a-zA-Z0-9_-]/g, "");
}


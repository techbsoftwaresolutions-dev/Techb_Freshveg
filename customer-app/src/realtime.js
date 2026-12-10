// Live updates (Socket.io) while the app is open: the order screen moves to
// "Packed", "Out for delivery"… the moment it happens, and the notification
// badge updates at once. With the app closed, push notifications take over
// (notifications.js).
//
//   const off = onLive("order:updated", (order) => …);
//   const off = onLive("notification", (note) => …);

import { AppState } from "react-native";
import { io } from "socket.io-client";
import { API_BASE_URL, api, loadSession } from "./api/client";

let socket = null;
let retryTimer = null;
const listeners = new Map(); // event -> Set(fn)

function emitLocal(event, payload) {
  (listeners.get(event) || []).forEach((fn) => {
    try {
      fn(payload);
    } catch {
      // one screen's bug must not stop the others
    }
  });
}

export async function startRealtime() {
  if (socket) return;
  const session = await loadSession();
  if (!session?.accessToken) return;

  socket = io(API_BASE_URL, {
    path: "/api/socket.io",
    auth: (cb) => {
      loadSession().then((s) => cb({ token: s?.accessToken || "" }));
    },
    // React Native: straight to WebSocket, long-polling if that fails.
    transports: ["websocket", "polling"],
    reconnectionDelay: 1500,
    reconnectionDelayMax: 15000,
  });

  socket.on("connect_error", () => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(async () => {
      if (!socket || socket.connected) return;
      // Usually an expired token: any API call refreshes it.
      await api.get("/auth/me").catch(() => {});
      socket?.connect();
    }, 6000);
  });
  socket.on("order:updated", (order) => emitLocal("order:updated", order));
  socket.on("notification", (note) => emitLocal("notification", note));
}

export function stopRealtime() {
  clearTimeout(retryTimer);
  socket?.disconnect();
  socket = null;
}

export function onLive(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}

// Back from the background: make sure the connection is up again.
AppState.addEventListener("change", (state) => {
  if (state === "active" && socket && !socket.connected) socket.connect();
});

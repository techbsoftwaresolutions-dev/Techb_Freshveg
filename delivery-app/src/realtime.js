// Live updates (Socket.io) while the partner app is open: a new order, or an
// order assigned to this rider, refreshes the queue at once instead of at the
// next 10-second check. With the app closed, push notifications ring instead
// (notifications.js; the server sends them for new and assigned orders).
//
//   const off = onLive(() => reload());   // any order event

import { AppState } from "react-native";
import { io } from "socket.io-client";
import { API_BASE_URL, api, loadSession } from "./api/client";

let socket = null;
let retryTimer = null;
const listeners = new Set();
const tell = (event, payload) => listeners.forEach((fn) => { try { fn(event, payload); } catch {} });

export async function startRealtime() {
  if (socket) return;
  const session = await loadSession();
  if (!session?.accessToken) return;
  socket = io(API_BASE_URL, {
    path: "/api/socket.io",
    auth: (cb) => { loadSession().then((s) => cb({ token: s?.accessToken || "" })); },
    transports: ["websocket", "polling"],
    reconnectionDelay: 1500,
    reconnectionDelayMax: 15000,
  });
  socket.on("connect_error", () => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(async () => {
      if (!socket || socket.connected) return;
      await api.get("/auth/me").catch(() => {}); // refreshes an expired token
      socket?.connect();
    }, 6000);
  });
  socket.on("order:new", (o) => tell("order:new", o));
  socket.on("order:updated", (o) => tell("order:updated", o));
  socket.on("notification", (n) => tell("notification", n));
}

export function stopRealtime() {
  clearTimeout(retryTimer);
  socket?.disconnect();
  socket = null;
}

export function onLive(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

AppState.addEventListener("change", (state) => {
  if (state === "active" && socket && !socket.connected) socket.connect();
});

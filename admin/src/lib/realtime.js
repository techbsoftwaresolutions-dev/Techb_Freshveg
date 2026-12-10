// Live updates from the server (Socket.io) while the admin panel is open:
// a new order rings within a second, and order lists refresh themselves when
// any order changes, instead of waiting for the next 20-second check.
//
// When the panel is closed, push notifications take over (public/sw.js) — a
// closed page runs nothing, so it cannot hold a connection open.
//
// Window events, for components to listen to:
//   hb:order-new      detail = { id, code, status, total, customerName, … }
//   hb:order-seen     detail = { id } — opened by someone, stop ringing
//   hb:order-updated  detail = same shape
//   hb:live           detail = true (connected) | false (not connected)

import { io } from "socket.io-client";
import { api, loadSession } from "../api/client";
import { queryClient } from "../api/queryClient";

const ORIGIN = import.meta.env.VITE_API_BASE_URL || window.location.origin;

let socket = null;
let users = 0;
let retryTimer = null;

// Screens that show orders refresh when one changes.
const ORDER_KEYS = ["/orders", "/reports", "/delivery", "/pos", "/customers"];
function refreshOrderScreens() {
  queryClient.invalidateQueries({
    predicate: (q) => ORDER_KEYS.some((prefix) => String(q.queryKey[0] || "").startsWith(prefix)),
  });
}

const fire = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

function connect() {
  if (socket) return;
  socket = io(ORIGIN, {
    path: "/api/socket.io",
    // Read on every (re)connect, so a refreshed token is used.
    auth: (cb) => cb({ token: loadSession()?.accessToken || "" }),
    transports: ["polling", "websocket"],
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });

  socket.on("connect", () => fire("hb:live", true));
  socket.on("disconnect", () => fire("hb:live", false));
  // Refused at the door: almost always an expired token. Any API call
  // refreshes it (client.js), then try again.
  socket.on("connect_error", () => {
    fire("hb:live", false);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(async () => {
      if (!socket || socket.connected || !loadSession()) return;
      await api.get("/auth/me", undefined, { force: true }).catch(() => {});
      socket?.connect();
    }, 5000);
  });

  socket.on("order:new", (order) => {
    fire("hb:order-new", order);
    refreshOrderScreens();
  });
  // Someone opened a new order: its alert stops here too.
  socket.on("order:seen", (order) => {
    fire("hb:order-seen", order);
    refreshOrderScreens();
  });
  socket.on("order:updated", (order) => {
    fire("hb:order-updated", order);
    refreshOrderScreens();
  });
}

// Called by every component that wants live updates; the connection is
// shared and closes when the last one stops.
export function startRealtime() {
  users += 1;
  connect();
  return () => {
    users -= 1;
    if (users > 0) return;
    clearTimeout(retryTimer);
    socket?.disconnect();
    socket = null;
  };
}

export const isLive = () => Boolean(socket?.connected);

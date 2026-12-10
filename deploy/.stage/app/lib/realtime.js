"use client";

// Live updates from the server (Socket.io) while the shopper has the site
// open: their order page moves to "Packed", "Out for delivery"… the moment it
// happens, and new messages (order updates, offers) appear at once.
//
// With the site closed, push notifications take over (public/sw.js and
// components/PushOptIn.jsx) — a closed page runs nothing.
//
// Window events, for components to listen to:
//   hb:order-updated  detail = { id, code, status, … }
//   hb:notification   detail = { id, event, title, body, order, … }

import { io } from "socket.io-client";
import { api, loadSession } from "./client-api";

let socket = null;
let users = 0;
let retryTimer = null;

function origin() {
  // Development can send API calls straight to the API's own port (client-api.js).
  const port = process.env.NEXT_PUBLIC_API_PORT;
  return port ? `${window.location.protocol}//${window.location.hostname}:${port}` : window.location.origin;
}

const fire = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

function connect() {
  if (socket || !loadSession()?.accessToken) return;
  socket = io(origin(), {
    path: "/api/socket.io",
    auth: (cb) => cb({ token: loadSession()?.accessToken || "" }),
    transports: ["polling", "websocket"],
    reconnectionDelay: 1500,
    reconnectionDelayMax: 15000,
  });

  // Refused at the door: usually an expired token. Any API call refreshes it.
  socket.on("connect_error", () => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(async () => {
      if (!socket || socket.connected || !loadSession()) return;
      await api.get("/auth/me", undefined, { force: true }).catch(() => {});
      socket?.connect();
    }, 6000);
  });

  socket.on("order:updated", (order) => {
    fire("hb:order-updated", order);
  });
  socket.on("notification", (note) => fire("hb:notification", note));
}

// Shared connection; closes when the last user stops (e.g. on sign-out).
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

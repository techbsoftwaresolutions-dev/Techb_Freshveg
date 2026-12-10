// Live updates over Socket.io: while the admin panel, the partner app, the
// customer app or the website is OPEN, a new order or a status change reaches
// it within a second instead of at its next poll.
//
// When a page or app is CLOSED nothing of ours runs on that device, so this
// cannot reach it: push notifications do that (push/webPush.service.js for
// browsers, notifications/channels.js for the phone apps). The two are used
// together — every event sent here is also pushed where it matters.
//
// Rooms:
//   staff     — admin-panel users allowed to see orders
//   partners  — delivery partners
//   user:<id> — one person, on every device they are signed in on
//
// One copy per process, kept on globalThis: the one-app upload compiles this
// file into more than one bundle, and they must all share the same server.

const { verifyAccessToken } = require("../modules/auth/token.service");
const { STAFF_ROLES } = require("../modules/auth/roles");

const PATH = "/api/socket.io";
const state = globalThis.__hbRealtime || (globalThis.__hbRealtime = { io: null });

function allowedOrigins() {
  const list = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  // Same rule as the REST API (app.js): unset allows every origin. The phone
  // apps send no Origin header and are allowed either way.
  return list.length ? (origin, done) => done(null, !origin || list.includes(origin)) : true;
}

function attach(httpServer) {
  if (state.io) return state.io;
  let Server;
  try {
    ({ Server } = require("socket.io"));
  } catch (err) {
    console.warn("[realtime] socket.io is not installed — live updates are off:", err.message);
    return null;
  }

  const io = new Server(httpServer, {
    path: PATH,
    serveClient: false,
    cors: { origin: allowedOrigins(), credentials: true },
    // Long-polling first, then WebSocket when the host allows it: behind a
    // proxy that blocks WebSocket upgrades the connection still works.
    transports: ["polling", "websocket"],
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  // Who is this? The app's own access token, sent in the handshake.
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("unauthorized"));
    try {
      const claims = verifyAccessToken(token);
      socket.data.user = { id: String(claims.sub), role: claims.role, permissions: claims.perms || [] };
      return next();
    } catch {
      // Expired: the client refreshes its token and connects again.
      return next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    const { id, role, permissions } = socket.data.user;
    socket.join(`user:${id}`);
    if (role === "delivery_partner") socket.join("partners");
    else if (STAFF_ROLES.includes(role) && permissions.includes("orders.view")) socket.join("staff");
  });

  state.io = io;
  console.log(`[realtime] live updates on ${PATH}`);
  return io;
}

const io = () => state.io;

// Never throws: a live update failing must not fail the thing that caused it.
function emit(rooms, event, payload) {
  try {
    if (state.io) state.io.to(rooms).emit(event, payload);
  } catch (err) {
    console.warn("[realtime] emit failed:", err.message);
  }
}

// The small, safe part of an order that screens need to refresh themselves.
function orderSummary(order) {
  return {
    id: String(order._id || order.id),
    code: order.code,
    status: order.status,
    total: order.pricing?.total ?? null,
    customer: order.customer ? String(order.customer) : null,
    customerName: order.customerSnapshot?.name || "",
    partner: order.delivery?.partner ? String(order.delivery.partner) : null,
    paymentMethod: order.payment?.method || "",
    at: new Date().toISOString(),
  };
}

// A customer has just placed (or paid for) an order: the admin and partners hear at once.
function newOrder(order) {
  emit(["staff", "partners"], "order:new", orderSummary(order));
}

// Any status/assignment change: admin screens, the customer and the rider refresh.
function orderUpdated(order) {
  const summary = orderSummary(order);
  const rooms = ["staff"];
  if (summary.customer) rooms.push(`user:${summary.customer}`);
  if (summary.partner) rooms.push(`user:${summary.partner}`);
  emit(rooms, "order:updated", summary);
}

// Someone opened a new order (or it moved on): every screen stops ringing for it.
function orderSeen(orderId) {
  emit(["staff", "partners"], "order:seen", { id: String(orderId) });
}

// A row in someone's notification feed (order update, offer, assignment).
function notification(userId, record) {
  emit(`user:${userId}`, "notification", {
    id: String(record._id),
    event: record.event,
    title: record.title,
    body: record.body,
    deeplink: record.deeplink || "",
    order: record.order ? String(record.order) : null,
    orderCode: record.orderCode || "",
    createdAt: record.createdAt,
  });
}

module.exports = { PATH, attach, io, newOrder, orderUpdated, orderSeen, notification };

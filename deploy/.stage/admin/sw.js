// Hosur Basket Admin service worker: receives "new order" pushes from the
// server even when the admin panel is closed or the phone is locked.
//
// It caches nothing — the admin always shows live data — but having a worker
// (plus manifest.webmanifest) is what lets phones install the admin as an
// app, and iPhones only deliver web notifications to an installed app.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
// The order was opened: its notification goes away (NotificationBell.jsx asks).
self.addEventListener("message", (event) => {
  if (event.data?.type !== "hb:clear") return;
  event.waitUntil(self.registration.getNotifications({ tag: event.data.tag }).then((list) => list.forEach((n) => n.close())));
});
// A fetch handler is part of what makes Chrome offer "Install app".
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const alert = data.alert !== false;
  // Open admin pages ring the shop's chosen alert sound (a notification can
  // only use the device's own notification sound).
  const ringOpenPages = self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((list) => list.forEach((c) => c.postMessage({ type: "hb:push", title: data.title, tag: data.tag, test: /^test-/.test(data.tag || "") })));
  event.waitUntil(Promise.all([ringOpenPages, 
    self.registration.showNotification(data.title || "Hosur Basket", {
      body: data.body || "",
      tag: data.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      // A new order stays on screen until someone acts on it, and rings
      // again even if an older alert with the same tag is still showing.
      requireInteraction: alert,
      renotify: Boolean(data.tag),
      vibrate: alert ? [300, 120, 300, 120, 600] : [200],
      timestamp: Date.now(),
      // Use the device's notification sound (never a silent alert).
      silent: false,
      data: { url: data.url || "/orders" },
    }),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/orders", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.location.origin));
      if (open) return open.focus().then((c) => (c || open).navigate(target)).catch(() => self.clients.openWindow(target));
      return self.clients.openWindow(target);
    })
  );
});

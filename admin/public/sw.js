// Receives "new order" pushes from the server, even when the admin page is closed.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  event.waitUntil(
    self.registration.showNotification(data.title || "Hosur Basket", {
      body: data.body || "",
      tag: data.tag,
      icon: "/icon-192.png",
      requireInteraction: true,
      data: { url: data.url || "/orders" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/orders", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.location.origin));
      if (open) return open.navigate(target).then((c) => c && c.focus());
      return self.clients.openWindow(target);
    })
  );
});

// Shows an alert on the owner's device when an order comes in, even while the store is closed on it.
// It is installed only when the owner turns alerts on in admin. It keeps no pages, so the store is never out of date.
let testing = 0;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("message", (e) => { if (e.data === "test") testing = Date.now(); });
self.addEventListener("push", (e) => e.waitUntil((async () => {
  let title = "New order", body = "Tap to open your orders.", tag = "order";
  if (Date.now() - testing < 30000) {
    testing = 0; tag = "test"; title = "Order alerts are on"; body = "This device will tell you about new orders.";
  } else try {
    const { last } = await (await fetch("/api/admin/latest", { credentials: "same-origin" })).json();
    if (last) {
      title = last.changed ? `Order ${last.no} was changed` : `New order ${last.no}`;
      body = `₹${last.total.toLocaleString("en-IN")}. Tap to open your orders.`;
      tag = "order-" + last.no;
    }
  } catch {} // offline or logged out: the plain words above still say there is an order
  await self.registration.showNotification(title, { body, tag, renotify: true, requireInteraction: true, icon: "/icons/192.png" });
})()));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((c) => c.url.endsWith("#admin"));
    return open ? open.focus() : self.clients.openWindow("/#admin");
  })());
});

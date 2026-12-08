// Vado's service worker: shows low balance alerts and opens the app when tapped.
self.addEventListener("push", (event) => {
  let msg = { title: "Vado", body: "", url: "/app" };
  try { msg = { ...msg, ...event.data.json() }; } catch { /* plain text or empty */ }
  event.waitUntil(self.registration.showNotification(msg.title, { body: msg.body, icon: "/icon-512.png", badge: "/icon-512.png", data: { url: msg.url } }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/app";
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) if (c.url.includes("/app") && "focus" in c) return c.focus();
    return self.clients.openWindow(url);
  })());
});

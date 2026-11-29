self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {
    /* Show a generic alert. */
  }
  if (payload.type === "message" && /^[a-f0-9-]{36}$/.test(payload.issueId || "")) {
    event.waitUntil(
      self.registration.showNotification("New SpareKey worker message", {
        body: "A guest left an update for your assigned property task. Open SpareKey to read it.",
        icon: "/sparekey-icon-192.png",
        badge: "/sparekey-icon-192.png",
        tag: `sparekey-message-${payload.issueId}`,
        data: { url: "/sparekey-staff.html" },
      }),
    );
    return;
  }
  if (payload.type === "guest-call" && /^[a-f0-9-]{36}$/.test(payload.callId || "")) {
    event.waitUntil(
      self.registration.showNotification("Poppy is calling", {
        body: "Your property support is calling about your stay. Tap to answer.",
        icon: "/sparekey-icon-192.png",
        badge: "/sparekey-icon-192.png",
        tag: `sparekey-call-${payload.callId}`,
        requireInteraction: true,
        renotify: true,
        vibrate: [300, 150, 300, 150, 300],
        data: { url: `/sparekey-guest.html?call=${payload.callId}` },
      }),
    );
    return;
  }
  if (payload.type === "voice-message" && /^[a-f0-9-]{36}$/.test(payload.messageId || "")) {
    event.waitUntil(
      self.registration.showNotification("Voice message from Poppy", {
        body: "An update about your stay. Tap to listen.",
        icon: "/sparekey-icon-192.png",
        badge: "/sparekey-icon-192.png",
        tag: `sparekey-voice-${payload.messageId}`,
        data: { url: `/sparekey-guest.html?message=${payload.messageId}` },
      }),
    );
    return;
  }
  if (payload.type !== "call" || !/^[a-f0-9-]{36}$/.test(payload.callId || "")) return;
  event.waitUntil(
    self.registration.showNotification("Incoming SpareKey call", {
      body: "A property task is waiting. Open SpareKey to answer.",
      icon: "/sparekey-icon-192.png",
      badge: "/sparekey-icon-192.png",
      tag: `sparekey-call-${payload.callId}`,
      requireInteraction: true,
      renotify: true,
      vibrate: [180, 120, 180],
      data: { url: `/sparekey-staff.html?call=${payload.callId}` },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url || "/sparekey-staff.html";
  event.waitUntil(
    (async () => {
      const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
      const page = new URL(path, self.location.origin).pathname;
      const existing = windows.find((client) => new URL(client.url).pathname === page);
      if (existing) {
        await existing.navigate(path);
        return existing.focus();
      }
      return clients.openWindow(path);
    })(),
  );
});

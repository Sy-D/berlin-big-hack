// Where each live interface runs. Switch with ?env=gcp in the URL, or the E key in the deck.
// Fill in the gcp block once the stack is deployed; nothing else in the deck needs to change.
window.DECK_CONFIG = {
  env: "local",
  envs: {
    local: {
      label: "local",
      landing: "http://localhost:5173/", // web app: split-view landing, 3D building + chat (make web-dev)
      guestApp: "http://localhost:3100/", // SpareKey guest terminal: talk or type to Poppy (make up)
      guestAppInvite: "http://localhost:3100/sparekey-guest.html", // guest app from an invite link
      softphone: "http://localhost:8000/voice", // brain softphone: invite and call the guest
      guestPage: "http://localhost:8000/guest", // guest page with every step timed
      brain: "http://localhost:8000/", // case brain dashboard: run panel, decision tree, graph
      trace: "http://localhost:8000/trace", // decision trace: handoffs between agents
      tickets: "http://localhost:8000/tickets", // ticket board
      hausmeister3d: "http://localhost:5173/hausmeister", // Hausmeister 3D view lit by live tickets
      hausmeisterBoard: "http://localhost:8000/hausmeister", // Hausmeister tickets per building
      staffApp: "http://localhost:3100/sparekey-staff.html", // technician / staff phone app
      office: "http://localhost:3100/sparekey.html", // office console
      phoenix: "http://localhost:6006/", // traces
      neo4j: "http://localhost:7474/", // knowledge graph browser
    },
    gcp: {
      label: "gcp",
      landing: "https://REPLACE-ME.example/",
      guestApp: "https://REPLACE-ME.example/guest-terminal/",
      guestAppInvite: "https://REPLACE-ME.example/guest-terminal/sparekey-guest.html",
      softphone: "https://REPLACE-ME.example/brain/voice",
      guestPage: "https://REPLACE-ME.example/brain/guest",
      brain: "https://REPLACE-ME.example/brain/",
      trace: "https://REPLACE-ME.example/brain/trace",
      tickets: "https://REPLACE-ME.example/brain/tickets",
      hausmeister3d: "https://REPLACE-ME.example/hausmeister",
      hausmeisterBoard: "https://REPLACE-ME.example/brain/hausmeister",
      staffApp: "https://REPLACE-ME.example/guest-terminal/sparekey-staff.html",
      office: "https://REPLACE-ME.example/guest-terminal/sparekey.html",
      phoenix: "",
      neo4j: "",
    },
  },
};

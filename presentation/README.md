# SpareKey presentation (first iteration)

A 2-minute HTML deck that follows the team's storyline (flipchart, 29 Nov) and shows the **real running
interfaces** in each slide: the landing page, the guest terminal (phone), the case brain, the Hausmeister 3D view
and staff app.

| File                                 | What it is                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| [`index.html`](index.html)           | The deck (7 slides, 1920 × 1080, scales to any screen)                                   |
| [`brain.html`](brain.html)           | One slide: how the case brain decides (agents, guards in code, after the visit) and the stress lab's results |
| [`config.js`](config.js)             | URLs of the live interfaces per environment (`local`, `gcp`)                             |
| [`SCRIPT.md`](SCRIPT.md)             | The 2:00 voice-over with timings and on-screen actions                                   |
| [`CONTEXT.md`](CONTEXT.md)           | Company, challenge, product names, demo data, facts we may claim                         |
| [`USER_STORIES.md`](USER_STORIES.md) | User stories per party, mapped to slides and live screens                                |
| [`INSTRUCTIONS.md`](INSTRUCTIONS.md) | How to edit, extend, restyle and record the deck (for people and coding agents)          |
| `assets/`                            | SpareKey logo                                                                            |
| `shots/`                             | Optional fallback screenshots, `shots/<config key>.png` (e.g. `shots/hausmeister3d.png`) |

## Run

The deck must be served over `http://localhost` (not opened as a file) so the embedded apps can use the microphone.

```bash
make up            # case brain :8000, guest terminal and staff app :3100 (see docs/DEMO.md)
make web-dev       # landing page and Hausmeister 3D view :5173
python3 -m http.server 4173 -d presentation     # or: bunx serve presentation -l 4173
# open http://localhost:4173
```

Each frame shows a live/offline dot. Offline frames show how to start that service (or `shots/<key>.png`).

## Keys

| Key                              | Action                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| → / Space / PageDown, ← / PageUp | next, previous (works with a presentation clicker)                                             |
| 1–7, Home, End                   | jump                                                                                           |
| T / R                            | start-stop / reset the 2:00 timer                                                              |
| N                                | speaker notes                                                                                  |
| P                                | presenter window (notes, timer, next slide) synced with the deck: put it on your second screen |
| H                                | hide controls (do this before recording)                                                       |
| L                                | screenshots instead of live frames                                                             |
| E                                | switch environment `local` ↔ `gcp` (or `?env=gcp` in the URL)                                  |
| O                                | overview                                                                                       |
| F                                | fullscreen                                                                                     |

When you click into a live app, keys go to that app. Click on the dark slide area (or use the ← → buttons bottom
right) to drive the deck again.

## Known issue: the SpareKey API forbids framing

`backend/sparekey-api` uses `helmet()` with its default `X-Frame-Options: SAMEORIGIN`, so the guest terminal and staff
app (:3100) stay blank inside the deck (the case brain :8000 and the web app :5173 embed fine). Two options:

1. During the demo, press **↗** on that frame to open the app in its own window.
2. Allow framing from the deck in development only, in `backend/sparekey-api/server/app.js`:
   ```js
   app.use(
     helmet({
       contentSecurityPolicy: false,
       xFrameOptions: !process.env.DECK_ORIGIN && { action: "sameorigin" },
     }),
   );
   // and send Content-Security-Policy: frame-ancestors 'self' <DECK_ORIGIN> when DECK_ORIGIN is set
   ```
   Not applied yet: it changes a security header, so it needs a reviewed PR.

## Cloud

Fill the `gcp` block in `config.js` once the stack runs on Google Cloud (`deploy/gcp-vm`). Nothing else changes.
Use HTTPS origins; the microphone only works on HTTPS or localhost.

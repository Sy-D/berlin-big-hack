# Instructions for iterating on the deck

For teammates and for coding agents. Read `CONTEXT.md` first (what we may claim) and `SCRIPT.md` (the timing).

## Structure of `index.html`

- One `<section class="slide">` per slide, in order. Attributes:
  - `data-pane`: `landing`, `guest`, `tech`, `technician`, `graph` (sets the coloured pane chip)
  - `data-budget`: seconds in the 2:00 recording (the sum is the timer target)
  - `data-title`: shown in the overview and the presenter window
- Inside a slide: `.top` (brand + step number + pane chip), `.body` (left `.copy`, right `.live`), and
  `<aside class="notes">` with the spoken text (keep it identical to `SCRIPT.md`).
- A live interface is a `.frame` with `data-key="<config key>"`:
  - `.frame.browser` (classes `wide`, `mid`, or an inline width) or `.frame.phone`
  - the iframe gets its URL from `config.js` (`DECK_CONFIG.envs[env][key]`); never hard-code a URL in the HTML
  - the fallback card shows when the service is offline; `shots/<key>.png` is used if present
- `[data-link="<key>"]` anchors get the URL text from the config (used on slide 07).

## Add or change a slide

1. Copy an existing `<section>` with the same layout. Change `data-*`, step number, copy and notes.
2. For a new live screen, add its key to both `local` and `gcp` in `config.js`.
3. Update `SCRIPT.md` (row, timing) so the budgets still add up to 120 s.
4. Check every slide at 1920 × 1080 and at 1440 × 900 (the stage scales; nothing may overflow the right edge).

## Design rules (the Arbio brand, `frontend/shared-tokens/arbio.css`)

- Light stage: ink `#121212` on white, filled grey cards `#F3F3F3` (no borders, no shadows), muted text `#666666`.
  Arbio lime `#DDF299` only as a fill behind ink text (tags, highlights, active state), never as text. Colour means
  state: violet `#7C3AED` = SpareKey/Poppy acted, red = needs a human, amber = waiting, blue = a team is working,
  green = done/live.
- Fonts: Inter Tight 400 (headlines), Inter (text), Geist Mono (tags, numbers, labels, URLs). No emoji, no stock images.
- One headline per slide with the key phrase on a lime highlight; at most 4 bullets; one claim per bullet.
- Every slide shows something running. If a screen is not ready, use a screenshot in `shots/`, never a fake mock.

## Writing rules (from `AGENTS.md`)

Plain, specific English. No filler (leverage, seamless, robust, cutting-edge), no emoji headings. Use Arbio's words:
case, job, Guest Communication, Property Management, Hausmeister. Guest-facing lines say Poppy.

## Record

See `SCRIPT.md` "Before recording". Hide controls with **H**, fullscreen **F**, presenter window **P** on the second
screen, timer **T**.

## Ideas for the next iteration

- Replace the fallback cards with real screenshots in `shots/` once each screen is final.
- Add the crossed-out building case (Studio 11 + Balcony 21) as an optional Q&A slide.
- Sync the deck with the demo: a small script that seeds Anna's case before slide 02.
- Point `config.js` `gcp` at the Cloud deployment and record against it.
- Make the guest terminal and staff app embeddable (see README "Known issue").

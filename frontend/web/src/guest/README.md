# Guest flow

Served at `/guest` (`src/routes/guest.tsx`); the landing page's "Try the guest flow" links here. It restores the
prompt-hero direction from the closed `proto/landing-prompt-neon` branch (PR #56), rebuilt on the shared chat pieces in
`src/components/chat/` and restyled to the Arbio tokens in `frontend/shared-tokens/arbio.css`.

The first screen, top to bottom: the question, one line on what SpareKey does, one apartment (Unit 4, a still), the
example reports as pills (the same examples swap inside the empty field) and the field, docked at the bottom of the
screen. A report turns the hero into a chat, as deindeutschland's hero chat does: the title and the apartment step
aside, the field stays docked and the answers stack above it. SpareKey shows the thinking orb, then a triage card. The
chat goes full screen, Escape or the close button ends it, and ended chats stay under the field as earlier reports for
the tab (`sessionStorage`, parsed with zod).

Scrolling on fades the apartment out (scroll-driven CSS; no change under reduced motion), inks a one-line statement
word by word, and continues into three story panels: Units 4 and 7 on one riser, the stopcock and the 60-second key
box, and "Is the hot water back?". On wide screens with WebGL 2 the landing page's 3D building stays pinned beside the
panels and shows the panel in the middle of the screen: both units lit on the riser, then Unit 4 open with its
stopcock marked, then the building again. It is the scene from `src/landing/scene.ts`, driven only through its public
`SceneView`. Phones and browsers without WebGL 2 get a still in each panel. Four example numbers close the page.

| File           | Role                                                                                   |
| -------------- | -------------------------------------------------------------------------------------- |
| `page.tsx`     | Hero and chat: the log above the docked field, full screen, Escape, the example tiles. |
| `chat-log.tsx` | The reports, the thinking orb and the triage card.                                     |
| `use-chat.ts`  | The demo chat: a short pause, then the matching plan; earlier reports for the tab.     |
| `scenarios.ts` | Demo triage plans and field examples. Fake data.                                       |
| `story.tsx`    | The story panels, the pinned building, the key-box demo and the guest's confirmation.  |

Motion comes from `src/components/motion/`, shared with the landing page:

- `RollingNumber` rolls each digit up from 0 the first time the number is on screen. Each reel moves with a CSS
  transform chosen by its `data-digit` attribute. NumberFlow was the first choice, but it appends a `<style>` element
  to its shadow root, and the production CSP (`style-src-elem 'self'` plus one hash) blocks it; a Playwright probe
  under the CSP recorded the `style-src-elem` violation.
- `ScrollWords` turns words from grey to ink as the line scrolls up (arbio.com's manifesto). The scroll position only
  picks how many words are ink; nothing is pinned.
- `reveal` is a ref callback for deindeutschland's `.enter`: below-the-fold children rise out of a blur (opacity,
  translateY and blur, 900 ms, `cubic-bezier(.22,1,.36,1)`), one after the other.

Under `prefers-reduced-motion` the numbers show their values, the words are ink and nothing is hidden, from the first
render. Everything follows the production CSP: no style attributes, no injected `<style>`; measured values go through
CSSOM. `e2e/guest.pw.ts` serves the built app with that CSP and fails on any violation.

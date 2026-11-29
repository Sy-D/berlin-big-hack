# Landing page: split view

The main landing page, served at `/` (`src/routes/index.tsx`). It started as the split-view direction among several
landing-page prototypes (issue #4); `/proto/landing-split` now redirects to `/`. The units overview moved to `/app`,
and `/units` stays reachable without a link from the landing page. The other prototype directions stay on their own
branches.

A top bar carries the brand on the left and an empty account slot on the right (`data-slot="account"`). The Log in
button and its dialog go there; this page does not build them.

The 3D demo building sits on one side and a chat on the other: 55/45 side by side on wide screens, and on phones the
building on top at 45% of the screen with the chat below and its field docked at the bottom. A guest taps an apartment
to look inside, then taps the riser, the stopcock, the key box, the front door or the apartment itself to mark it as
not working or needing attention. Marked parts glow in the model and wait as chips in the chat field. Sending the
message sends the text and the marks as one request. The reply groups the marks into tickets and lights the units on
them: a riser marked in Unit 4 joins the open cold-shower report from Unit 7, so Units 4 and 7 share one ticket.

A message with nothing marked is triaged from its words. An apartment named in the text ("Key box for Unit 4 won't
open") counts as marked. Words such as "anywhere in the building", "several floors" or "entrance" open one ticket for
the whole building and light every unit. Without either, hot water points at the riser in Unit 4, the key box at Unit
2, Wi-Fi at Unit 5, a leak at Unit 6 and heating at Unit 8, and a wet ceiling waits for the guest to tap the room.
Anything else goes to the host on duty. The reply then invites the guest to mark the part if it is somewhere else; it
never waits for a mark.

Stacked units share the riser and the ceiling between them. `UNIT_ABOVE` in `parts.ts` records which unit sits directly
above which. A wet ceiling in Unit 4 puts Unit 7 above on the same ticket as the likely source, and a leak in Unit 7
adds a ceiling check for Unit 4 below. The model lights the likely source in violet and the unit to check with a
lighter glow, each with its own label.

The example prompts follow the selection: building-wide reports while the whole building is in view, reports that
name the apartment once one is open, and reports about the marked part once a part is marked (`examplesFor` in
`reply.ts`).

Below the split view the page scrolls on to four sections (`sections.tsx`): a one-line manifesto, three cards for the
guest, the operator and the technician, six stat tiles marked "Example data", and two calls to action. "Try the guest
flow" links to `/guest` (`src/guest/README.md`); "Open the Hausmeister view" links to `/hausmeister`. Full screen chat
hides the sections.

The sections move with the pieces in `src/components/motion/`: the manifesto's words turn from grey to ink as it
scrolls up (`ScrollWords`), the role cards and calls to action rise out of a blur when they reach the screen
(`reveal`), and the stat numbers roll up from 0 once per page view (`RollingNumber`). Reduced motion shows the final
state at once.

The page follows the Arbio brand, measured from arbio.com. The values live in `frontend/shared-tokens/arbio.css`, which `src/base.css` maps into Tailwind (`@theme static`): ink
#121212 on white, greys #f3f3f3, #e2e2e2 and #939393 (large text and non-text only; small muted text uses #666666),
lime #ddf299 only behind ink (eyebrow tags, selected states) and in the prompt beam. Inter Tight stands in for the
commercial Neue Haas Grotesk Display at weight 400, Inter is the body face and Geist Mono sets tags, numbers and button
labels. Cards are filled, without borders or shadows. The 3D glows in `scene.ts` keep their blue and violet; the scene
reads them from the same tokens (`--color-lit`, `--color-source`, `--color-broken`, `--color-attention`) as the labels
over the model.

The building mixes three kinds of flat, one kind per column: the hero apartment on the shared riser (Units 1, 4, 7), a
two-room flat (Units 2, 5, 8) and a studio (Units 3, 6, 9). All of them use the "Textured dollhouse" look from PR #40:
baked lightmaps and small tiling textures, no lights in the scene. Phones and touch screens load 1024 px lightmaps
instead of 2048 px. The models, their sizes and how to rebuild them: `frontend/assets3d/README.md`, section Textured dollhouse.
A tap on the canvas first tests the fittings' own meshes and only then their enlarged tap targets, which overlap where
fittings sit close (the apartment's stopcock inside the riser's target, the two-room flat's key box beside its door).

The still (`public/landing/building-riser.webp`, 980 px wide, transparent) is the canvas after the riser report lights
Units 4 and 7: a Playwright screenshot of the built app at 1280 x 860 and device scale 2, with the panel background,
labels and buttons hidden through CSSOM, cropped to the building in Blender and encoded with
`cwebp -q 85 -alpha_q 100 -metadata none`.

The list under the model marks the same parts from the keyboard. Under `prefers-reduced-motion` the camera cuts and
the glows switch without easing. Without WebGL 2 a still stands in and the list keeps working.

| File              | Role                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| `page.tsx`        | The marks, the chat turns and the lit units. Taps on the model go through here.                  |
| `model-panel.tsx` | Canvas, unit labels, apartment picker, mark status and the list of toggle buttons.               |
| `scene.ts`        | The three.js scene, loaded as its own chunk: pick targets, glows, halos, camera per unit.        |
| `chat.tsx`        | The chat: removable chips over the owner's prompt input, example pills, ticket cards.            |
| `models.test.ts`  | Every model has the parts a guest can mark, its lightmap and only image files beside it.         |
| `sections.tsx`    | The sections below the split view: manifesto, role cards, example stats, calls to action.        |
| `parts.ts`        | The parts a guest can mark, their names ("Riser in Unit 4") and the request schema (zod).        |
| `reply.ts`        | Demo triage: marks to tickets from fixed playbooks. Covered by `reply.test.ts` (`bun test`).     |
| `building/`       | The demo building and its layout, generated by `generate-layout.ts`; `layout.test.ts` checks it. |

The chat uses the owner's ported pieces in `src/components/chat/`: `PromptInput` with speech to text and swapping
examples, `useExampleIndex`, `ChatTools` (close and full screen), `ChatHistory` and the card styles in
`chat.module.css`. With parts marked, the field sends even when it is empty (`allowEmptySubmit`), and its
placeholder reads "Add a detail (optional)". A message carries at most one mark per markable part and 500 characters;
dictated text is cut to that length, and a request that still fails the schema keeps the draft and the chips. Ended
chats stay in the earlier-reports list for the page view, once each.

Everything follows the production CSP (`deploy/gcp-vm/host/Caddyfile`): no inline styles and no blob or data URLs.
Labels and the cursor move through CSSOM. `e2e/landing.pw.ts` serves the built app with that CSP, marks the riser
from the list, sends a message, triages text-only messages, checks the sections and both calls to action, runs axe, taps
every fitting of Units 4, 5 and 6 (one per kind of flat) on the canvas, checks that each screen size fetches exactly its
models and lightmaps with no failed fetch, and fails on any CSP console message, any `securitypolicyviolation` event or
page error. Zod runs jitless (`src/zod-config.ts`, imported first in `main.tsx`), so
its `new Function` probe never reaches the CSP. The budget exempts this page's scene module by name; see
`frontend/web/docs/gates.md`.

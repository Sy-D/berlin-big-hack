# Landing page: split view

The main landing page, served at `/` (`src/routes/index.tsx`). It started as one of several landing-page directions
(issue #4); `/proto/landing-split` now redirects to `/`. The units overview moved to `/app`, and `/units` stays
reachable without a link from the landing page. The files stay in this folder because they share the building layout
and the chat pieces with `../landing-prompt-neon/`.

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

The list under the model marks the same parts from the keyboard. Under `prefers-reduced-motion` the camera cuts and
the glows switch without easing. Without WebGL 2 a still stands in and the list keeps working.

| File              | Role                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `page.tsx`        | The marks, the chat turns and the lit units. Taps on the model go through here.              |
| `model-panel.tsx` | Canvas, unit labels, apartment picker, mark status and the list of toggle buttons.           |
| `scene.ts`        | The three.js scene, loaded as its own chunk: pick targets, glows, halos, camera per unit.    |
| `chat.tsx`        | The chat: removable chips over the owner's prompt input, example pills, ticket cards.        |
| `parts.ts`        | The parts a guest can mark, their names ("Riser in Unit 4") and the request schema (zod).    |
| `reply.ts`        | Demo triage: marks to tickets from fixed playbooks. Covered by `reply.test.ts` (`bun test`). |

The building layout and the demo building come read-only from `../landing-prompt-neon/building/`. The chat uses the
owner's ported pieces from `../landing-prompt-neon/`: `PromptInput` with speech to text and swapping examples,
`useExampleIndex`, `ChatTools` (close and full screen), `ChatHistory` and the card styles in `chat.module.css`.
`useChat` and `ChatLog` stay unused: they carry text-only reports and the neon triage plans, and this page sends marks
with every message. With parts marked, the field sends even when it is empty (`allowEmptySubmit`), and its
placeholder reads "Add a detail (optional)". A message carries at most one mark per markable part and 500 characters;
dictated text is cut to that length, and a request that still fails the schema keeps the draft and the chips. Ended
chats stay in the earlier-reports list for the page view, once each.

Everything follows the production CSP (`infra/gcp-vm/host/Caddyfile`): no inline styles and no blob or data URLs.
Labels and the cursor move through CSSOM. `e2e/landing-split.pw.ts` serves the built app with that CSP, marks the riser
from the list, sends a message, triages text-only messages, runs axe, and fails on any CSP console message, any
`securitypolicyviolation` event or page error. Zod runs jitless (`src/zod-config.ts`, imported first in `main.tsx`), so
its `new Function` probe never reaches the CSP. The budget exempts this page's scene module by name; see
`apps/web/docs/gates.md`.

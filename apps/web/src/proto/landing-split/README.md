# Landing page prototype: split view

Route `/proto/landing-split`. One of several landing-page directions for Spare Key (issue #4).

The 3D demo building sits on one side and a chat on the other: 55/45 side by side on wide screens, and on phones the
building on top at 45% of the screen with the chat below and its field docked at the bottom. A guest taps an apartment
to look inside, then taps the riser, the stopcock, the key box, the front door or the apartment itself to mark it as
not working or needing attention. Marked parts glow in the model and wait as chips in the chat field. Sending the
message sends the text and the marks as one request. The reply groups the marks into tickets and lights the units on
them: a riser marked in Unit 4 joins the open cold-shower report from Unit 7, so Units 4 and 7 share one ticket.

The list under the model marks the same parts from the keyboard. Under `prefers-reduced-motion` the camera cuts and
the glows switch without easing. Without WebGL 2 a still stands in and the list keeps working.

| File              | Role                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `page.tsx`        | The marks, the chat turns and the lit units. Taps on the model go through here.              |
| `model-panel.tsx` | Canvas, unit labels, apartment picker, mark status and the list of toggle buttons.           |
| `scene.ts`        | The three.js scene, loaded as its own chunk: pick targets, glows, halos, camera per unit.    |
| `chat.tsx`        | A plain chat: log, field with removable chips, thinking orb, ticket cards.                   |
| `parts.ts`        | The parts a guest can mark, their names ("Riser in Unit 4") and the request schema (zod).    |
| `reply.ts`        | Demo triage: marks to tickets from fixed playbooks. Covered by `reply.test.ts` (`bun test`). |

The building layout and the demo building come read-only from `../landing-prompt-neon/building/`. The chat uses the
owner's ported pieces from `../landing-prompt-neon/`: `PromptInput` with speech to text and swapping examples,
`useExampleIndex`, `ChatTools` (close and full screen), `ChatHistory` and the card styles in `chat.module.css`.
`useChat` and `ChatLog` stay unused: they carry text-only reports and the neon triage plans, and this page sends marks
with every message. An example sent from a pill or from the empty field brings the part it is about, so "No hot water
in the shower" marks the riser in Unit 4. Ended chats stay in the earlier-reports list for the page view.

Everything follows the production CSP (`infra/gcp-vm/host/Caddyfile`): no inline styles and no blob or data URLs.
Labels and the cursor move through CSSOM. `e2e/landing-split.pw.ts` serves the built app with that CSP, marks the riser
from the list, sends a message, and fails on any CSP message or page error.

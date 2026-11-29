# Demo on one laptop

Everything runs locally: the SpareKey API and web app, the case brain with its dashboard, two MCP servers, Neo4j and
Phoenix. The guest's phone is either an Android emulator or a second Chrome window. Plan about 15 minutes.

## Before the demo

```bash
make env                 # .env files, shared brain token, Web Push keys (keys stay in ignored files)
make up                  # build and start 7 containers on 127.0.0.1
make web-dev             # web app on :5173 with the caretaker 3D view (second terminal)
make guest-reset         # optional: forget guest usernames from earlier runs
```

Keys in `backend/case-brain/.env`: `GEMINI_API_KEY` (agents), `GRADIUM_API_KEY` (speech), optionally
`OPENROUTER_API_KEY` (Jev classifier) and `TAVILY_API_KEY` (web search). `make env` copies the Gradium key to the
SpareKey API if it has none; the SpareKey API does not start without it. Check: http://localhost:8000/api/channels shows `"speech": "gradium"` and
`sparekey` with `"ready": true`.

The phone, pick one:

- **Android emulator** (looks like a phone). Once: `make phone-setup` (downloads about 1.5 GB). Then `make phone`
  boots it, forwards ports 3100 and 8000 to the laptop and opens the guest app in Chrome. The emulator needs about
  2 GB of free memory next to the stack. In Chrome on the phone, "Add to home screen" installs the guest app.
- **Second Chrome window**: an incognito window or another Chrome profile, so it has its own sign-in. Open the
  invite link there.

Allow the microphone and notifications on the phone when asked.

## The story

0. **The guest talks to Poppy** (http://localhost:3100). Type or tap the orb and say "the radiator in the bedroom is cold";
   Poppy asks for the property code (**LST-7304**, Loft 31) and the name (**Anna**), then sends the report. Within
   about 15 s the case brain's booking (technician and time), its reply and the caretaker ticket appear as chat
   bubbles and the ticket progress bar moves to _in progress_. Answer "it's fixed" or "still cold" to close or reopen
   the case. Other stays: **LST-7302** Katrin (Balcony 21), **LST-7301** Felix (Studio 11).

1. **A guest writes or talks** (http://localhost:8000/guest). Pick a reservation, press the mic and describe a
   problem ("there is a leak in the bathroom"). Every step is timed: speech to text, each agent, text to speech.
   Follow up with a correction and "when does the technician come?": the brain stays on the same case, does not
   greet again, does not book a second job, and answers the status question in about 2 seconds.
2. **What the brain decided** (http://localhost:8000/). The run's decision tree: evidence, precedents, the
   playbook guards, the booked vendor and budget. **Tickets** (http://localhost:8000/tickets) shows the case.
3. **A photo**: on `/guest`, pick Anna and press **Boiler F.28** (or **Photo** for your own), then send. The card
   under the message shows what the vision agent read, where the photo is stored and what it was linked to.
   **Note with a hidden instruction** shows that text in an image is never followed and codes never leak.
   `make -C backend/case-brain photo-check` runs the same use case automatically
   (`backend/case-brain/docs/PHOTO_USECASE.md`).
4. **The guest gets the app, without a phone number.** On http://localhost:8000/voice pick the same guest and press
   **Invite guest to the app**. Open the link on the phone (emulator: `make phone LINK='<link>'`, quote it).
   The guest picks a username and turns on call notifications.
5. **The brain calls the guest.** Back on `/voice`, press **Call guest in the app**. The phone rings (with the app
   closed it rings through a notification). Accept and talk: "is the technician still coming today?". The answer
   comes from the case. Say "thanks, bye" to end. The call and its turns appear in the case's events.
6. **The guest calls Poppy**: on the phone, **Call Poppy**, then hold the talk button while speaking. Report a new
   problem ("water is leaking under the kitchen sink"). The answer ends with "Would you like us to call you back?":
   - say **yes**: `/voice` lists the call-back under "Booked call-backs"; it rings after 20 seconds, or press
     **Ring now**. The call opens with the case's latest status.
   - say **no**: a voice message with the status arrives in the app (notification, player on the home screen).
     `make -C backend/case-brain call-check ARGS=--ptt=yes` (or `no`) runs the same flow with a scripted caller.
7. **The building in 3D** (http://localhost:5173/caretaker, after `make web-dev`). Klaus Becker's Lindenhof
   buildings are drawn with the Blender apartment model. Open it next to `/guest` and report a cold radiator as a
   Lindenhof guest (Loft 31, Balcony 21 or Studio 11): when the brain books the job, that flat turns amber, or red
   when the ticket is blocked or urgent, without reloading, and the shared riser lights up. Click the flat, or type its name in the search above the building, to filter
   its tickets; open one to see the job, the web alternatives and the trace, and change its status with an argument
   and reasoning steps.
8. **The Hausmeister board** (http://localhost:8000/hausmeister). The same ticket in the plain board, which also
   opens, updates, reassigns, removes and archives tickets. On the tickets page, mark the vendor sick (or `POST /api/jobs/{id}/disruption`): the ticket turns
   **blocked** and a list of heating services near 10437 Berlin appears, found on the web. Change the status, add a
   note or reassign it with an argument, evidence and reasoning steps; the trace shows every change.
9. **The team side** (http://localhost:3100/sparekey-staff.html and `/sparekey.html`): the office console and the
   staff app: tasks by property code, workers by username, username calls to workers,
   follow-ups. The first time, create the office account under **Set up the SpareKey office**: the office email is
   `SPAREKEY_OFFICE_EMAIL` and the setup code is `SPAREKEY_SETUP_TOKEN`, both in `backend/sparekey-api/.env`; pick a
   username and a password of at least 12 characters. For a worker, press **Create invitation** under **Worker
   roles** and join with that code in a second Chrome profile.
10. **Observability**: http://localhost:6006 (Phoenix) has a trace per run with a span per agent (model, tokens,
    tokens per second); http://localhost:8000/api/metrics/inference summarises latency and cost per stage and agent;
    http://localhost:7474 shows the knowledge graph.

## Staff login (`/ops`)

The public landing page is at http://localhost:5173/ (guest flow). Clicking **Log in** in the top-right opens the 2FA sign-in dialog and lands on `/ops` (the caretaker / operations split view). Visiting `/ops`, `/caretaker`, or `/hausmeister` without a full session redirects to `/` and opens the login dialog.

To seed the local demo staff account and generate its TOTP enrollment file:

```bash
bun run dev:services                  # Postgres on 127.0.0.1:15432
bun run db:migrate                    # apply schema migrations
bun run db:seed                       # creates the staff user and writes .env.staff-enrollment.json (gitignored)
bun run dev                           # starts API (:3000) and web (:5173)
```

Sign in with `STAFF_EMAIL` and `STAFF_PASSWORD` from `.env` (defaults in `.env.example`), then enter the 6-digit TOTP code generated from the `totpURI` in `.env.staff-enrollment.json` (scan it in any authenticator app or generate a code from its `secret` parameter). Never commit `.env` or `.env.staff-enrollment.json`.

## If something does not work

| Symptom                                     | Fix                                                                                                                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| "speech is off: set GRADIUM_API_KEY"        | add the key to `backend/case-brain/.env`, `make env`, `make up`                                                                        |
| "The guest has not joined the SpareKey app" | send the invite and open it on the phone first                                                                                         |
| "The guest app is offline …"                | open the guest app on the phone, or turn on call notifications there                                                                   |
| phone shows "site can't be reached"         | `make phone` again (it re-runs `adb reverse`)                                                                                          |
| no ring with the app closed                 | emulator needs the Google Play image (the default); allow notifications                                                                |
| mic blocked                                 | the page must be on `localhost` or HTTPS; `10.0.2.2` does not count                                                                    |
| the agent talks over you or answers late    | `make -C backend/case-brain call-check` runs a scripted caller and times it; use a headset so the agent's voice does not reach the mic |

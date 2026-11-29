# Context for the presentation

## Event and challenge

BIG BERLIN HACK, 28–29 November 2026, Arbio track **"From guest problem to fixed"**. Arbio's brief: fix the guest's
problem without a person if you can; when you cannot, take the grunt work off the person who steps in, and chase the
fix through the teams until it is actually done. Arbio provided a data pack (10 flats in Berlin and Vienna, about 100
reservations, chats, jobs, locks, knowledge, emails, 14 situations; snapshot Sat 28 Nov 10:00) and their guest
reservation page design. All their data is invented.

## Arbio (the client and judge)

| Fact                       | Value                                                                               | Source                   |
| -------------------------- | ----------------------------------------------------------------------------------- | ------------------------ |
| What                       | AI-native operator of furnished short-stay flats for travellers and business guests | Arbio                    |
| Where                      | Berlin headquarters; flats in Germany and Austria (Europe)                          | Arbio                    |
| Size                       | 2,000+ apartments (other sources say 1,500+ in DE and AT)                           | Arbio press, trade press |
| Funding                    | $36M Series A, October 2025, led by Eurazeo                                         | Arbio press release      |
| What they already automate | pricing, accounting, guest communication, maintenance scheduling                    | Arbio                    |
| Their stated gap           | decision knowledge (what to do next) and orchestration across teams                 | track brief              |

Claim only these figures in the deck. Say "2,000+" and attribute it to Arbio if asked.

## Arbio's rules we show (from their `HOW_WE_WORK.md`)

Fix first, compensate second. Hand over to a team, not a person; Guest Communication stays responsible for the
guest. Urgent at once, high within 2 h, medium same day, low within 24 h. **A case is done only when the fix is
confirmed and the guest has been told.** Owners talk only to Property Management. Nights and weekends: one person
on the night phone.

## Names

- **SpareKey**: our team and the suite behind Poppy: case brain, dashboards for property managers and Hausmeister,
  3D building view, office and worker apps.
- **Poppy** (by Arbio): the AI call and chat assistant guests talk to. Guest-facing text says Poppy.
- **SpareKey guest terminal**: the guest app (installable PWA, Android launcher) where the guest calls Poppy.

## Demo data (from Arbio's pack)

| Who                                                  | Where                                                                                           | Use                                                |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Anna Zielińska, partner, son 2 y                     | Lindenhof Loft 31, back building, 3rd floor, own gas boiler (Vaillant ecoTEC, 2009, fault F.28) | the hero story; property code **LST-7304**         |
| Katrin / Sarah (data pack name varies per demo seed) | Lindenhof Balcony 21, front building, 2nd floor                                                 | building heating maintenance (code LST-7302)       |
| Felix / Daniel                                       | Lindenhof Studio 11, front building, 1st floor, lock battery 9 %                                | prevented lockout (code LST-7301)                  |
| Klaus Becker                                         | Hausmeister for Lindenhof                                                                       | technician / caretaker view                        |
| Haustechnik Kowalczyk                                | heating technician                                                                              | booked today 16:00 (+€180 weekend) or Monday 08:00 |

Lindenhof: Lindenhofer Straße 38, 10437 Berlin (Prenzlauer Berg). Front building + green courtyard + back building.

## What runs (live in the deck)

| Slide      | Interface                                   | Local URL                                               | Started by     |
| ---------- | ------------------------------------------- | ------------------------------------------------------- | -------------- |
| 01         | Landing page (3D building + chat)           | http://localhost:5173/                                  | `make web-dev` |
| 02, 03, 06 | SpareKey guest terminal                     | http://localhost:3100/ (invite: `/sparekey-guest.html`) | `make up`      |
| 03         | Brain softphone                             | http://localhost:8000/voice                             | `make up`      |
| 04         | Case brain dashboard (decision tree, graph) | http://localhost:8000/                                  | `make up`      |
| 05         | Hausmeister 3D view                         | http://localhost:5173/hausmeister                       | `make web-dev` |
| 05         | Staff app                                   | http://localhost:3100/sparekey-staff.html               | `make up`      |

Full demo walkthrough: `docs/DEMO.md`. Features: `docs/FEATURES.md`. Endpoints: `docs/ENDPOINTS.md`.

## Features worth naming (all implemented, see `docs/FEATURES.md`)

Calls and chat in five languages (Gradium), hold-to-talk and Smart Turn end-of-turn detection, calls by username
without a phone number, call-back offer or voice message, photos as evidence (vision agent reads F.28), one
conversation per case (no second booking), planner limited to playbook steps, deterministic guards (budget,
compensation caps, safety), vendor drop-out with web alternatives (Tavily), Hausmeister 3D view lit by live tickets,
decision tree and trace with evidence for every decision, timings and cost per agent (Phoenix), golden evaluation
scenarios, Vonage Verify 2FA for staff, ClickHouse events, Google Cloud deployment, Aikido security scanning.

## Judging angle

Arbio has seen auto-replies. Most teams demo a chatbot. We show the **next move**: one case that plans, books,
updates every party and closes only when the guest confirms.

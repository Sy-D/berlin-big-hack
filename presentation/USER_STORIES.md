# User stories

Each story names the party, the need, the outcome, where the deck shows it, and how we know it works.
Live screens: see `CONTEXT.md`. Acceptance checks run against the local stack (`make up`, `make web-dev`).

## Guest (Anna, Loft 31)

**G1. Report without friction.** As a guest with a broken boiler, I want to open the SpareKey guest terminal and call
Poppy without a phone number, so I can get help in my language at any hour.
Slide 02. _Accept:_ from the guest terminal, Call Poppy connects; identification by property code LST-7304 and name.

**G2. Be heard and get a time.** As a guest, I want Poppy to understand my problem in a normal conversation and tell
me what happens next and when, so I am not left waiting without a time.
Slide 03. _Accept:_ the reply names the booked technician time from the case; interrupting Poppy stops its speech;
no codes or phone numbers are spoken.

**G3. Follow progress without asking.** As a guest, I want to see the progress of my request in the app, so I do not
have to chase anyone.
Slides 03, 06. _Accept:_ the progress bar and chat bubbles update within about 15 s of the brain booking the job.

**G4. Confirm the fix.** As a guest, I want to say whether it is really fixed, so the case does not close while I am
still cold.
Slide 06. _Accept:_ "It's fixed" resolves the case; "still cold" reopens it and notifies the worker again.

## Guest Communication (Lena, day shift; Marek, night phone)

**C1. See why the brain acted.** As Guest Communication, I want every automated step with its reason and evidence,
so I can trust it or take over.
Slide 04. _Accept:_ the dashboard's decision tree lists triage, evidence, playbook step, guard result and booking
for the run of Anna's call.

**C2. Only what needs me.** As Guest Communication, I want money, moves and safety to wait for my approval, so the
AI never commits Arbio beyond its limits.
Slide 04 (guards). _Accept:_ a step above the compensation cap is blocked and shown as needing a human.

## Hausmeister / technician (Klaus Becker, Haustechnik Kowalczyk)

**H1. The job finds me.** As a Hausmeister, I want new jobs to appear on my phone and in my buildings view with the
flat history and access window, so I arrive prepared.
Slide 05. _Accept:_ after the booking, Loft 31 changes colour in the 3D view without reload, and the job shows in the
staff app.

**H2. Plans B when a vendor drops out.** As a Hausmeister, I want a blocked ticket to come with alternatives, so I
can re-book quickly.
Slide 05 (Q&A). _Accept:_ marking the vendor sick turns the ticket blocked and lists heating services near 10437
Berlin.

**H3. Every change has a reason.** As a Hausmeister, I want status changes, notes and reassignments to carry an
argument and evidence, so the next person understands the history.
Slide 05. _Accept:_ the ticket trace shows each change with its reasoning.

## Property Management and owner

**P1. Owner only when needed.** As Property Management, I want owner consent requested only when the repair exceeds
the budget or changes the flat, so owners are not bothered with every job.
Q&A. _Accept:_ the playbook routes owner contact through Property Management only.

## Arbio (judges, operations leadership)

**A1. See the whole system in two minutes.** As an Arbio judge, I want to see guest, brain and technician working on
one real case, so I can judge whether it would replace the manual chase.
Slides 01–07. _Accept:_ every slide shows a running interface (live dot green), and the story uses Arbio's own data.

**A2. Know how it is built.** As Arbio's tech lead, I want the architecture and the tools named, so I can judge the
effort to adopt it.
Slide 07. _Accept:_ three panes, one case brain, tools listed (Gemini + ADK, Gradium, Neo4j, MCP, Phoenix, Tavily,
Vonage, ClickHouse, Google Cloud, Aikido).

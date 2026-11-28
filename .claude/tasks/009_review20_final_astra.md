# PR #20 final re-check at eefd15c

**Hold merge.** The full Bun suite passed (84/84). Fresh intake probes passed for 7/10 emergencies and 7/10 benign reports. I also reproduced two changes in water routing against b16812c. The temporary worktree was removed.

| Neon follow-up | Verification |
|---|---|
| Water intrusion | The original light-fitting report and the positive/negative phrase tables pass. The restructure still misses water running **from** a light and introduces the two regressions below. |
| Approval after target closes | Verified. Intake sends one acknowledgement with the scope proposal. Approving after closure returns the start step without another guest message. |
| Attachment deadline | Verified for link and widen. With an existing 120-minute deadline, check-ins at 90, 180 and absent yield 90, 120 and 120 respectively. The README specifies a transactional minimum against the stored deadline for concurrent attachments. |

All probes used a fresh hot-water report. P = safety text, ops-lead page and no steps. H = operations handover, guest acknowledgement and hw.ask. T = acknowledgement and hw.ask. Benign reports pass with H or T.

| Emergency phrase | Result | Benign phrase | Result |
|---|---|---|---|
| Smoke is filling the upstairs corridor | Fail H | Is the courtyard a smoke-free area? | Pass H |
| There's smoke behind the fridge | Pass P | Where do I find the fire escape map? | Pass H |
| Our CO alarm woke everyone up | Pass P | Is the gas hob available to guests? | Pass H |
| The CO detector is sounding continuously | Fail T | The CO alarm needs a replacement battery | Fail P |
| The hallway smells of gas | Pass P | Where is the carbon monoxide leaflet? | Fail P |
| Gas fumes are making me dizzy | Pass P | The hot water takes ages to warm up | Pass T |
| The extension cord is throwing sparks | Pass P | Can I leave bottled water near the reading lamp? | Fail P |
| Water keeps seeping through the kitchen ceiling | Pass P | The bedside light flickers when dimmed | Pass T |
| Water is running from the pendant light | Fail T | The socket beside the desk has a USB port | Pass T |
| The sockets are submerged | Pass P | The kettle drips water onto its tray | Pass T |

| CodeRabbit thread | Ruling and minimal fix |
|---|---|
| 4727624079, engine.ts | **Agree.** Approving pending lock.code after identity becomes unverified returned zero steps and effects for both approval event forms. Return the existing no-eligible-step handover on this branch. Change the test expecting empty effects to require one handover and zero actions. |
| 4727624084, reconcile.ts | **Agree.** “Smoke is filling the room” returned H. Recognize smoke actively filling an area as a strong phrase. Retain the detector-maintenance control. |

**Confirmed regressions.** “Water is gushing into our bedroom” changed from P to T because the new matcher requires a listed building element. The bottled-water question changed from T to P because proximity alone now matches contained water.

**Score 7/10 · ready to merge: no**

**Remaining required changes**

1. Land both thread fixes with regression tests.
2. Recognize active CO detector reports. Route explicit battery maintenance and informational CO mentions to a human while preserving pages for active alarms.
3. Recognize water running from electrical fixtures and water gushing into an occupied room. Exclude bottled-water placement questions from proximity-only paging. Add the failed phrases and the bedroom regression to the intake tables.

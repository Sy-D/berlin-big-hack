# Search and filters

The search above the caretaker's 3D buildings at `/caretaker` (`src/caretaker/page.tsx`). Ported from PR #66, which
built it against demo data at `/proto/search`; here it reads the caretaker's buildings from the generated layout and
their tickets from the case brain (`src/caretaker/search.ts` turns both into a `Portfolio`).

A caretaker types into one field and gets buildings, flats and tickets, grouped by kind, four per group with the total
in the group heading. Four filter menus narrow the results: building, status (the case brain's seven), problem (the
ticket categories present in the data) and urgency (P1 to P4). Each chosen value shows as a chip that removes only
itself. Choosing a result calls `onSelect({ kind, id })`.

## Contract

```tsx
<PortfolioSearch
  portfolio={caretakerPortfolio(buildings, tickets)}
  onSelect={({ kind, id }) => select(kind, id)}
/>
```

| `kind`     | `id`                                 | The caretaker page                                        |
| ---------- | ------------------------------------ | --------------------------------------------------------- |
| `building` | the data pack's building id, `bld-…` | shows that building, whole building                       |
| `unit`     | the data pack's unit id, `unt-…`     | shows its building and selects the flat; camera frames it |
| `ticket`   | the case brain's ticket id           | as for the unit (or whole building), and opens the ticket |

There is no city facet or kind: the generated layouts carry no city, and one caretaker looks after one area.

`UnitHoverCard` wraps a focusable React Aria trigger (a `Button`) and shows the flat's name, building and open tickets;
each ticket in it calls `onOpenTicket(id)`. `UnitCardBody` is the same card without buttons, for the card that follows
the pointer over the model (`src/caretaker/building-view.tsx`).

## Rules

- The building filter narrows every kind. Status, problem and urgency narrow tickets; a building or flat stays while
  one of its tickets passes, so "Loft" with status Open lists only the lofts with an open ticket.
- A filter option shows how many tickets it would leave: the query and every other filter applied, this option chosen.
  An option that would leave none is disabled unless it is already chosen.
- Every query word must start a word of the result. "Loft 3" finds "Loft 31". Accents and ß fold, so "strasse" finds
  "Straße".
- Colours follow the 3D glow (`src/caretaker/overlay.ts`): red for a blocked ticket or an open P1, amber for other open
  tickets, grey while waiting, hollow when done. Removed and archived tickets are left out.
- Tickets sort open first, then by urgency, then most recently changed.

## Motion

All of it off under `prefers-reduced-motion`:

- Popovers (results, menus, hover cards) grow from their trigger: 180 ms from opacity 0, scale 0.97 and a 4px blur on
  `cubic-bezier(0.23, 1, 0.32, 1)`; they leave in 100 ms.
- Filter triggers press to scale 0.96 in 110 ms and spring back in 420 ms on `cubic-bezier(0.34, 1.56, 0.64, 1)`. A
  trigger stays lime while its facet has a chosen value.
- Hover cards open after 500 ms and close 150 ms after the pointer leaves.

## Why some primitives use hooks

`ComboBox`, `MenuButton` and `TagGroup` in `components/ui` are built on the `react-aria` and `react-stately` hooks, not
on React Aria Components. React Aria Components build a collection by rendering into a document of their own; Redact
0.3.1 creates nodes with the global `document`, so every React Aria Components collection (ListBox, ComboBox, Select,
Menu, TagGroup, GridList, Table) throws "Cannot set property previousSibling" when it mounts. React DOM works.
`Popover`, `Dialog` and `PreviewTrigger` (under `HoverCard`) do not build collections and work under both renderers.
`no-restricted-imports` in `.oxlintrc.json` rejects the collection components in `frontend/web`.

| File                   | Role                                                                  |
| ---------------------- | --------------------------------------------------------------------- |
| `engine.ts`            | Matching, filters, facet counts, chips, highlighting, flat summaries. |
| `portfolio-search.tsx` | The field, the filter menus and the chips.                            |
| `filter-menu.tsx`      | One facet as a multi-select menu with counts and a clear action.      |
| `active-filters.tsx`   | The chips and "Clear all".                                            |
| `result-row.tsx`       | One result: icon, highlighted title, detail and status.               |
| `unit-hover-card.tsx`  | The flat card.                                                        |

Tests: `src/caretaker/search.test.ts` (engine with the caretaker's data) and `e2e/caretaker.pw.ts`.

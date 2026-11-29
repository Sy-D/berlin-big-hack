# Search and filters

The search that sits above the 3D model on the landing page. The demo lives at `/proto/search`
(`src/routes/proto.search.tsx`); the landing page does not use it yet.

A host types into one field and gets cities, buildings, units and tickets, grouped by kind, four per group with the
total in the group heading. Five filter menus narrow the results: city, building, status (open, with technician,
waiting on guest, fixed), problem (hot water, heating, key box, Wi-Fi, leak) and urgency. Each chosen value shows as a
chip that removes only itself. Choosing a result calls `onSelect({ kind, id })`; the landing page will fly the camera
there.

## Contract for the landing page

```tsx
<PortfolioSearch onSelect={({ kind, id }) => flyTo(kind, id)} />
```

| `kind`     | `id`                                                               |
| ---------- | ------------------------------------------------------------------ |
| `city`     | `berlin`                                                           |
| `building` | `berlin-demo` (the building the landing page draws in 3D)          |
| `unit`     | `berlin-demo/4`: building id and the number on the door            |
| `ticket`   | `T-1042`; the ticket in `demoPortfolio.tickets` names its `unitId` |

`UnitHoverCard` wraps a focusable React Aria trigger (a `Button`) and shows the unit's name, whether it is ready for
the next guest, its open issues and a "Report a problem" button that calls `onReport(unitId)`.

## Rules

- City and building narrow every kind. Status, problem and urgency narrow tickets; a city, building or unit stays while
  one of its tickets passes, so "Unit 4" with status Open lists only the Unit 4 that has an open ticket.
- A filter option shows how many tickets it would leave: the query and every other filter applied, this option chosen.
  An option that would leave none is disabled unless it is already chosen.
- Every query word must start a word of the result. "Unit 4" finds Unit 4 and not Unit 14. Accents and ß fold, so
  "strasse" finds "Straße".
- A unit is guest-ready while none of its open tickets is urgent.
- The demo data is parsed with zod when the module loads (`data.ts`); a ticket for an unknown unit is refused.

## Motion

Ported from the Tendigo dashboard prototypes (`proto/020-varianten`), all of it off under `prefers-reduced-motion`:

- Popovers (results, menus, hover cards) grow from their trigger: 180 ms from opacity 0, scale 0.97 and a 4px blur on
  `cubic-bezier(0.23, 1, 0.32, 1)`; they leave in 100 ms. The surface is 90% opaque with a 14px backdrop blur.
- Filter triggers press to scale 0.96 in 110 ms and spring back in 420 ms on `cubic-bezier(0.34, 1.56, 0.64, 1)`. A menu
  opens on press start, so the same press plays once as it opens, and the trigger keeps a pressed background while
  its menu is open.
- The field's focus ring and halo fade in over 150 ms. Arrow-key movement through results and menus is not animated.
- Hover cards open after 500 ms and close 150 ms after the pointer leaves; moving to the next unit while one is open
  skips the delay and the motion.

## Why some primitives use hooks

`ComboBox`, `MenuButton` and `TagGroup` in `components/ui` are built on the `react-aria` and `react-stately` hooks, not
on React Aria Components. React Aria Components build a collection by rendering into a document of their own; Redact
0.3.1 creates nodes with the global `document`, so every React Aria Components collection (ListBox, ComboBox, Select,
Menu, TagGroup, GridList, Table) throws "Cannot set property previousSibling" when it mounts. React DOM works.
`Popover`, `Dialog` and `PreviewTrigger` (under `HoverCard`) do not build collections and work under both renderers.

| File                   | Role                                                                   |
| ---------------------- | ---------------------------------------------------------------------- |
| `data.ts`              | Types, labels, the zod schema and the demo portfolio.                  |
| `engine.ts`            | Matching, filters, facet counts, chips and highlighting. Pure; tested. |
| `portfolio-search.tsx` | The field, the filter menus and the chips.                             |
| `filter-menu.tsx`      | One facet as a multi-select menu with counts and a clear action.       |
| `active-filters.tsx`   | The chips and "Clear all".                                             |
| `result-row.tsx`       | One result: icon, highlighted title, detail and status.                |
| `unit-hover-card.tsx`  | The unit card.                                                         |
| `search-demo.tsx`      | The `/proto/search` page.                                              |

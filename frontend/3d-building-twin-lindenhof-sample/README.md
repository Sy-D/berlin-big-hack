# SpareKey building twin (Lindenhof sample)

A 3D model of the Lindenhof property for the Verwaltung team: both buildings, every flat, its equipment, and the
live state of each case and job from the SpareKey case brain. Prototype.

How it connects to the case brain, how cases are drawn, and what is still open: [`docs/BUILDING_TWIN.md`](../../docs/BUILDING_TWIN.md).

```sh
make up            # from the repository root: open http://localhost:8000/twin/
make twin-install  # once, for development
make dev           # case brain, SpareKey API and this app with hot reload on http://localhost:5174/twin/
make twin-test     # unit tests
```

| Folder | What |
| --- | --- |
| `src/twin/lindenhofData.ts` | geometry and equipment of the property, keyed by data-pack IDs |
| `src/twin/replayEngine.ts` | the recorded day used when the case brain is not reachable |
| `src/twin/liveOverlay.ts` | how a live case from `GET /api/cases` is drawn on a flat |
| `src/twin/apiClient.ts` | `GET /api/cases`, the `/api/stream` events, case actions |
| `src/twin/three/` | the three.js scene |
| `src/components/` | 3D and 2D views, case panel, replay dock, guest phone preview |

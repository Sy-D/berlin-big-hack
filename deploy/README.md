# Deployment

| Folder    | What                                                                                                   | Status                      |
| --------- | ------------------------------------------------------------------------------------------------------ | --------------------------- |
| `local/`  | `compose.yaml`: the demo stack on one machine (case brain, MCP servers, SpareKey API, Neo4j, Phoenix)  | in use (`make up`)          |
| `dev/`    | `compose.yaml`: SpareKey dev services (PostgreSQL 17, Mailpit, ClickHouse) and the Trivy policy for it | in use (`make sk-services`) |
| `gcp-vm/` | OpenTofu for the SpareKey deployment on Google Cloud                                                   | see its README              |

Both images build from the repository root, because each backend serves pages from `frontend/`. The Hausmeister
3D view is part of the web app (`make web-dev`); the case brain redirects the old `/twin/` link to it:

```bash
docker build -f backend/sparekey-api/Dockerfile -t sparekey-api:dev .
docker build -f backend/case-brain/Dockerfile -t sparekey-case-brain:dev .
```

`make build` and `make up` at the root do this through `local/compose.yaml`.

## Services in `local/compose.yaml`

| Service        | Image                                 | Port (127.0.0.1) | Notes                                                                    |
| -------------- | ------------------------------------- | ---------------- | ------------------------------------------------------------------------ |
| `sparekey-api` | `sparekey-api:dev`                    | 3100             | Node API plus the SpareKey web app; SQLite in the `sparekey-data` volume |
| `brain`        | `sparekey-case-brain:dev`             | 8000             | case brain API plus its dashboard; event log in the `state` volume       |
| `mcp-data`     | `sparekey-case-brain:dev`             | 8101             | MCP server: data pack and knowledge graph (read only)                    |
| `mcp-tools`    | `sparekey-case-brain:dev`             | 8102             | MCP server: web search, playbook steps                                   |
| `seed`         | `sparekey-case-brain:dev`             | none             | one-off job: loads the data pack, playbook and ontology into Neo4j       |
| `neo4j`        | `neo4j:2026.10.2-community`           | 7474, 7687       | knowledge graph                                                          |
| `phoenix`      | `arizephoenix/phoenix:22.1.0-nonroot` | 6006             | traces (tmpfs, lost on restart)                                          |

Host ports can be moved with `SPAREKEY_PORT`, `BRAIN_PORT`, `MCP_DATA_PORT`, `MCP_TOOLS_PORT`, `NEO4J_HTTP_PORT`,
`NEO4J_BOLT_PORT` and `PHOENIX_PORT`; `make ports` checks they are free. The seed job retries while a new Neo4j
database is still starting.

Secrets come from the root `.env` (git-ignored; `make env` creates it). A `backend/<service>/.env`, if present, overrides it for that service.
The Arbio data pack is mounted read-only from `ARBIO_DATA_HOST_DIR` (the root Makefile sets it from `DATA`).

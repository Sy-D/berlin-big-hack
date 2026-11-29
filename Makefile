# Build and run everything in this repository. `make help` lists targets.
#
#   backend/case-brain     Python case brain that also serves frontend/brain-dashboard  :8000
#   backend/sparekey-api      Node API that also serves frontend/sparekey-web                 :3100
#   backend/api            SpareKey TypeScript API (Bun)                               :3000
#   frontend/web           SpareKey web app (Vite)                                     :5173
#   frontend/3d-building-twin-lindenhof-sample   3D building twin, served by the case brain at /twin/ (dev :5174)
#   backend/packages, frontend/packages   shared TypeScript libraries (Bun workspaces)
#   deploy/local           docker compose for the case brain and SpareKey stack
#   deploy/dev             docker compose for SpareKey dev services (PostgreSQL, Mailpit, ClickHouse)
#   deploy/gcp-vm          Google Cloud deployment (OpenTofu)
SHELL := /bin/bash
DATA ?= ../arbio-bbh-2026/data
export ARBIO_DATA_HOST_DIR := $(abspath $(DATA))
BRAIN := backend/case-brain
API := backend/sparekey-api
TWIN := frontend/3d-building-twin-lindenhof-sample
COMPOSE := docker compose --env-file $(BRAIN)/.env -f deploy/local/compose.yaml

# Host ports of the stack (all on 127.0.0.1). Override any of them when something else holds the default.
export SPAREKEY_PORT ?= 3100
export BRAIN_PORT ?= 8000
export MCP_DATA_PORT ?= 8101
export MCP_TOOLS_PORT ?= 8102
export NEO4J_HTTP_PORT ?= 7474
export NEO4J_BOLT_PORT ?= 7687
export PHOENIX_PORT ?= 6006
PORT_VARS := SPAREKEY_PORT BRAIN_PORT MCP_DATA_PORT MCP_TOOLS_PORT NEO4J_HTTP_PORT NEO4J_BOLT_PORT PHOENIX_PORT

.PHONY: help setup env build test lint run run-api run-brain ports up down logs ps seed open clean phone-setup phone guest-reset \
	twin-install twin-lock twin-typecheck twin-dev twin-build twin-test twin-check dev \
	sk-install sk-env sk-services sk-services-down sk-db sk-api sk-web sk-run sk-test sk-gates test-all

help: ## list targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-17s %s\n", $$1, $$2}'

# ---------------- local development (no containers) ----------------
setup: env ## install dependencies for both backends (npm, uv)
	cd $(API) && npm ci
	$(MAKE) -C $(BRAIN) setup

env: ## create the .env files from their examples (all keys optional)
	@test -f $(API)/.env || (cp $(API)/.env.example $(API)/.env && echo "created $(API)/.env")
	@$(MAKE) -s -C $(BRAIN) env
	@deploy/local/link-env.sh

test: ## tests of the case brain, SpareKey API and the building twin
	cd $(API) && npm test
	$(MAKE) -C $(BRAIN) test DATA=$(ARBIO_DATA_HOST_DIR)
	$(MAKE) -s twin-test

lint: ## lint the case brain (ruff) and check the Node sources parse
	$(MAKE) -C $(BRAIN) lint
	cd $(API) && for f in server/*.js ../../frontend/sparekey-web/*.js; do node --check $$f || exit 1; done

run-api: ## run the SpareKey API and web app on :3100
	cd $(API) && npm start

run-brain: ## run the case brain and its dashboard on :8000, or BRAIN_PORT (no containers, no models)
	$(MAKE) -C $(BRAIN) run DATA=$(ARBIO_DATA_HOST_DIR) PORT=$(BRAIN_PORT)

run: ## run both backends side by side (Ctrl-C stops both)
	@trap 'kill 0' INT TERM EXIT; \
	  $(MAKE) -s run-brain & \
	  $(MAKE) -s run-api & \
	  wait

# ---------------- containers (deploy/local) ----------------
build: env ## build the Docker images (sparekey-api, case-brain)
	$(COMPOSE) build

ports: ## check that the stack's host ports are free (ports held by this stack's own containers are fine)
	@busy=0; for v in $(PORT_VARS); do p=$${!v}; \
	  ours=$$(docker ps --filter "publish=$$p" --format '{{.Names}}' | grep '^sparekey-' | head -1); \
	  [ -n "$$ours" ] && continue; \
	  other=$$(docker ps --filter "publish=$$p" --format '{{.Names}}' | head -1); \
	  if [ -n "$$other" ]; then echo "port $$p ($$v) is held by container $$other"; busy=1; \
	  elif ss -ltnH "sport = :$$p" 2>/dev/null | grep -q .; then echo "port $$p ($$v) is held by another process"; busy=1; fi; \
	done; \
	if [ $$busy = 1 ]; then echo "stop what holds it, or move the port, e.g. make up NEO4J_HTTP_PORT=17474"; exit 1; fi

up: env ports ## start the whole stack: SpareKey, case brain, MCP servers, Neo4j, Phoenix
	@test -d "$(ARBIO_DATA_HOST_DIR)" || (echo "data pack not found at $(ARBIO_DATA_HOST_DIR); pass DATA=/path/to/arbio-bbh-2026/data" && exit 1)
	$(COMPOSE) up -d --build
	@echo "SpareKey API  http://localhost:$(SPAREKEY_PORT)   (public assistant, office console, staff and guest apps)"
	@echo "Case brain    http://localhost:$(BRAIN_PORT)   (API docs at /docs)"
	@echo "Twin          http://localhost:$(BRAIN_PORT)/twin/   (3D building twin, live)"
	@echo "Phoenix       http://localhost:$(PHOENIX_PORT)   (first login admin@localhost / admin)"
	@echo "Neo4j         http://localhost:$(NEO4J_HTTP_PORT)   (user neo4j, password in $(BRAIN)/.env)"

down: ## stop the stack (keeps data volumes)
	$(COMPOSE) down

logs: ## follow the logs of the application services
	$(COMPOSE) logs -f sparekey-api brain mcp-data mcp-tools

ps: ## container status
	$(COMPOSE) ps

seed: ## reload data pack, playbook and ontology into Neo4j
	$(COMPOSE) run --rm seed

open: ## open SpareKey and the case brain dashboard in the browser
	@for u in http://localhost:$(SPAREKEY_PORT) http://localhost:$(BRAIN_PORT); do xdg-open $$u 2>/dev/null || open $$u; done

clean: ## stop the stack, delete its volumes and local state
	-$(COMPOSE) down -v
	$(MAKE) -C $(BRAIN) clean
	rm -rf $(API)/data

# ---------------- demo phone and guest app ----------------
phone-setup: ## Android emulator for the demo: download the image (~1.5 GB, once) and create the AVD
	deploy/local/android-phone.sh setup

phone: ## boot the emulator, forward :3100 and :8000 to the laptop, open the guest app (LINK= an invite link)
	deploy/local/android-phone.sh start $(LINK)

guest-reset: ## forget every guest username, guest call and invite link in the running SpareKey API
	docker exec -w /app sparekey-sparekey-api-1 node server/reset-guests.js

# ---------------- 3D building twin (frontend/3d-building-twin-lindenhof-sample) ----------------
# `make up` builds it into the case brain image (http://localhost:8000/twin/). These targets are for working on it.
# They use a local Bun when there is one, otherwise Bun 1.4.5 in a container (host network, files owned by you).
TWIN_BUN := $(if $(shell command -v bun),cd $(TWIN) && bun,docker run --rm -t -u $$(id -u):$$(id -g) -e HOME=/tmp \
	-e CASE_BRAIN_URL -v "$(CURDIR)/$(TWIN)":/w -w /w --network host oven/bun:1.4.5-alpine bun)

twin-install: ## install the twin's packages (Bun)
	$(TWIN_BUN) install --frozen-lockfile

twin-lock: ## refresh the twin's bun.lock after changing its package.json
	$(TWIN_BUN) install --lockfile-only

twin-build: ## build the twin into its dist/; a case brain started with `make run` serves it at /twin/
	$(TWIN_BUN) run build

twin-typecheck: ## TypeScript check of the twin
	$(TWIN_BUN) run check

twin-dev: export CASE_BRAIN_URL = http://127.0.0.1:$(BRAIN_PORT)
twin-dev: ## twin dev server on :5174 with hot reload; /api goes to the case brain on BRAIN_PORT
	$(TWIN_BUN) run dev

twin-test: ## the twin's unit tests (replay engine, lenses, live overlay)
	cd $(TWIN) && node --experimental-strip-types --test src/twin/*.test.ts

twin-check: ## end-to-end: guest message -> case on a Lindenhof flat -> live stream -> twin (needs `make up`)
	$(MAKE) -C $(BRAIN) twin-check BRAIN=http://127.0.0.1:$(BRAIN_PORT)

dev: ## case brain, SpareKey and the twin dev server side by side, no containers (Ctrl-C stops all)
	@trap 'kill 0' INT TERM EXIT; \
	  $(MAKE) -s run-brain & \
	  $(MAKE) -s run-api & \
	  $(MAKE) -s twin-dev & \
	  wait

# ---------------- SpareKey: TypeScript API and web app (Bun) ----------------
DEV_COMPOSE := docker compose --env-file .env -f deploy/dev/compose.yaml

sk-install: ## install the Bun workspaces (backend/api, frontend/web, the packages)
	bun install --frozen-lockfile

sk-env: ## create .env for SpareKey from .env.example
	@test -f .env || (cp .env.example .env && echo "created .env")

sk-services: sk-env ## start PostgreSQL, Mailpit and ClickHouse for SpareKey
	$(DEV_COMPOSE) up -d --wait

sk-services-down: ## stop the SpareKey dev services
	$(DEV_COMPOSE) down

sk-db: sk-services ## migrate and seed the SpareKey database
	bun run db:migrate
	bun run db:seed

sk-api: ## run the SpareKey API on :3000
	bun backend/api/src/index.ts

sk-web: ## run the SpareKey web app on :5173
	bun run --cwd frontend/web vite --host 127.0.0.1

sk-run: sk-services ## run the SpareKey API and web app side by side (Ctrl-C stops both)
	@trap 'kill 0' INT TERM EXIT; \
	  $(MAKE) -s sk-api & \
	  $(MAKE) -s sk-web & \
	  wait

sk-test: ## SpareKey tests (bun test)
	bun test

sk-gates: ## the repository gates from AGENTS.md: format, lint, types, tests, audit
	bun run fmt:check
	bun run lint
	bun run check
	bun test
	bun run audit

test-all: test sk-test ## every test suite in the repository

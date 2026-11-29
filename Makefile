# Build and run everything in this repository. `make help` lists targets.
#
#   backend/case-brain     Python case brain that also serves frontend/brain-dashboard  :8000
#   backend/poppy-api      Node API that also serves frontend/poppy-web                 :3100
#   backend/api            Spare Key TypeScript API (Bun)                               :3000
#   frontend/web           Spare Key web app (Vite)                                     :5173
#   backend/packages, frontend/packages   shared TypeScript libraries (Bun workspaces)
#   deploy/local           docker compose for the case brain and Poppy stack
#   deploy/dev             docker compose for Spare Key dev services (PostgreSQL, Mailpit, ClickHouse)
#   deploy/gcp-vm          Google Cloud deployment (OpenTofu)
SHELL := /bin/bash
DATA ?= ../arbio-bbh-2026/data
export ARBIO_DATA_HOST_DIR := $(abspath $(DATA))
BRAIN := backend/case-brain
API := backend/poppy-api
COMPOSE := docker compose --env-file $(BRAIN)/.env -f deploy/local/compose.yaml

# Host ports of the stack (all on 127.0.0.1). Override any of them when something else holds the default.
export POPPY_PORT ?= 3100
export BRAIN_PORT ?= 8000
export MCP_DATA_PORT ?= 8101
export MCP_TOOLS_PORT ?= 8102
export NEO4J_HTTP_PORT ?= 7474
export NEO4J_BOLT_PORT ?= 7687
export PHOENIX_PORT ?= 6006
PORT_VARS := POPPY_PORT BRAIN_PORT MCP_DATA_PORT MCP_TOOLS_PORT NEO4J_HTTP_PORT NEO4J_BOLT_PORT PHOENIX_PORT

.PHONY: help setup env build test lint run run-api run-brain ports up down logs ps seed open clean phone-setup phone guest-reset \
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

test: ## run the tests of both backends
	cd $(API) && npm test
	$(MAKE) -C $(BRAIN) test DATA=$(ARBIO_DATA_HOST_DIR)

lint: ## lint the case brain (ruff) and check the Node sources parse
	$(MAKE) -C $(BRAIN) lint
	cd $(API) && for f in server/*.js ../../frontend/poppy-web/*.js; do node --check $$f || exit 1; done

run-api: ## run the Poppy API and web app on :3100
	cd $(API) && npm start

run-brain: ## run the case brain and its dashboard on :8000, or BRAIN_PORT (no containers, no models)
	$(MAKE) -C $(BRAIN) run DATA=$(ARBIO_DATA_HOST_DIR) PORT=$(BRAIN_PORT)

run: ## run both backends side by side (Ctrl-C stops both)
	@trap 'kill 0' INT TERM EXIT; \
	  $(MAKE) -s run-brain & \
	  $(MAKE) -s run-api & \
	  wait

# ---------------- containers (deploy/local) ----------------
build: env ## build the Docker images (poppy-api, case-brain)
	$(COMPOSE) build

ports: ## check that the stack's host ports are free (ports held by this stack's own containers are fine)
	@busy=0; for v in $(PORT_VARS); do p=$${!v}; \
	  ours=$$(docker ps --filter "publish=$$p" --format '{{.Names}}' | grep '^poppy-' | head -1); \
	  [ -n "$$ours" ] && continue; \
	  other=$$(docker ps --filter "publish=$$p" --format '{{.Names}}' | head -1); \
	  if [ -n "$$other" ]; then echo "port $$p ($$v) is held by container $$other"; busy=1; \
	  elif ss -ltnH "sport = :$$p" 2>/dev/null | grep -q .; then echo "port $$p ($$v) is held by another process"; busy=1; fi; \
	done; \
	if [ $$busy = 1 ]; then echo "stop what holds it, or move the port, e.g. make up NEO4J_HTTP_PORT=17474"; exit 1; fi

up: env ports ## start the whole stack: Poppy, case brain, MCP servers, Neo4j, Phoenix
	@test -d "$(ARBIO_DATA_HOST_DIR)" || (echo "data pack not found at $(ARBIO_DATA_HOST_DIR); pass DATA=/path/to/arbio-bbh-2026/data" && exit 1)
	$(COMPOSE) up -d --build
	@echo "Poppy         http://localhost:$(POPPY_PORT)"
	@echo "Case brain    http://localhost:$(BRAIN_PORT)   (API docs at /docs)"
	@echo "Phoenix       http://localhost:$(PHOENIX_PORT)   (first login admin@localhost / admin)"
	@echo "Neo4j         http://localhost:$(NEO4J_HTTP_PORT)   (user neo4j, password in $(BRAIN)/.env)"

down: ## stop the stack (keeps data volumes)
	$(COMPOSE) down

logs: ## follow the logs of the application services
	$(COMPOSE) logs -f poppy-api brain mcp-data mcp-tools

ps: ## container status
	$(COMPOSE) ps

seed: ## reload data pack, playbook and ontology into Neo4j
	$(COMPOSE) run --rm seed

open: ## open Poppy and the case brain dashboard in the browser
	@for u in http://localhost:$(POPPY_PORT) http://localhost:$(BRAIN_PORT); do xdg-open $$u 2>/dev/null || open $$u; done

clean: ## stop the stack, delete its volumes and local state
	-$(COMPOSE) down -v
	$(MAKE) -C $(BRAIN) clean
	rm -rf $(API)/data

# ---------------- demo phone and guest app ----------------
phone-setup: ## Android emulator for the demo: download the image (~1.5 GB, once) and create the AVD
	deploy/local/android-phone.sh setup

phone: ## boot the emulator, forward :3100 and :8000 to the laptop, open the guest app (LINK= an invite link)
	deploy/local/android-phone.sh start $(LINK)

guest-reset: ## forget every guest username, guest call and invite link in the running Poppy API
	docker exec -w /app poppy-poppy-api-1 node server/reset-guests.js

# ---------------- Spare Key: TypeScript API and web app (Bun) ----------------
DEV_COMPOSE := docker compose --env-file .env -f deploy/dev/compose.yaml

sk-install: ## install the Bun workspaces (backend/api, frontend/web, the packages)
	bun install --frozen-lockfile

sk-env: ## create .env for Spare Key from .env.example
	@test -f .env || (cp .env.example .env && echo "created .env")

sk-services: sk-env ## start PostgreSQL, Mailpit and ClickHouse for Spare Key
	$(DEV_COMPOSE) up -d --wait

sk-services-down: ## stop the Spare Key dev services
	$(DEV_COMPOSE) down

sk-db: sk-services ## migrate and seed the Spare Key database
	bun run db:migrate
	bun run db:seed

sk-api: ## run the Spare Key API on :3000
	bun backend/api/src/index.ts

sk-web: ## run the Spare Key web app on :5173
	bun run --cwd frontend/web vite --host 127.0.0.1

sk-run: sk-services ## run the Spare Key API and web app side by side (Ctrl-C stops both)
	@trap 'kill 0' INT TERM EXIT; \
	  $(MAKE) -s sk-api & \
	  $(MAKE) -s sk-web & \
	  wait

sk-test: ## Spare Key tests (bun test)
	bun test

sk-gates: ## the repository gates from AGENTS.md: format, lint, types, tests, audit
	bun run fmt:check
	bun run lint
	bun run check
	bun test
	bun run audit

test-all: test sk-test ## every test suite in the repository

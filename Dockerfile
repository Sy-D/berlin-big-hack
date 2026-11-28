# Release image for the lab VM. cloudbuild/release.yaml builds it from a clean archive of one
# commit. The API and the migration runner are self-contained Bun bundles, so the runtime image
# carries no node_modules (and none of the build tooling that production installs pull in).
FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /src
COPY . .
ARG VITE_PUBLIC_RELEASE
ARG RENDERER=redact
RUN test -n "$VITE_PUBLIC_RELEASE" \
  && bun install --frozen-lockfile \
  && bun run --filter @spare-key/api build:release \
  && bun run --filter @spare-key/web build

FROM oven/bun:1.4.5-distroless@sha256:3a210956422ad81cf7532e1fc1f2eb9275d6ef4c2337a9d25d530f798e80726a
ARG VITE_PUBLIC_RELEASE
LABEL org.opencontainers.image.title="spare-key" \
  org.opencontainers.image.revision="${VITE_PUBLIC_RELEASE}"
WORKDIR /app
COPY --from=build /src/apps/api/dist/index.js /src/apps/api/dist/migrate.js ./api/
# migrate.js reads ../migrations relative to itself.
COPY --from=build /src/packages/db/migrations ./migrations
# The VM copies these files out of the image and Caddy serves them.
COPY --from=build /src/apps/web/dist ./web
ENV NODE_ENV=production \
  BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
USER 65532:65532
WORKDIR /app/api
ENTRYPOINT ["/usr/local/bin/bun"]
CMD ["index.js"]

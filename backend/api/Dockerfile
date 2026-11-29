# Release image for the lab VM (deploy/gcp-vm): the API plus the built web app on one origin.
# Build from the repository root:
#   docker build --platform linux/amd64 -f backend/api/Dockerfile --build-arg VITE_PUBLIC_RELEASE="$(git rev-parse --short HEAD)" .
# The API is a self-contained Bun bundle, so the runtime image carries no node_modules.
FROM oven/bun:1.4.5@sha256:3aa040e5445efa09d75bb428a64ba50db13e2b3ac9b6b0c7f145615f62b2ee18 AS build
WORKDIR /src
COPY . .
ARG VITE_PUBLIC_RELEASE
RUN test -n "$VITE_PUBLIC_RELEASE" \
  && bun install --frozen-lockfile \
  && bun run --filter @sparekey/api build:release \
  && bun run --filter @sparekey/web build

FROM oven/bun:1.4.5-distroless@sha256:3a210956422ad81cf7532e1fc1f2eb9275d6ef4c2337a9d25d530f798e80726a
ARG VITE_PUBLIC_RELEASE
LABEL org.opencontainers.image.title="sparekey" \
  org.opencontainers.image.revision="${VITE_PUBLIC_RELEASE}"
WORKDIR /app
COPY --from=build /src/backend/api/dist/index.js ./api/index.js
COPY --from=build /src/frontend/web/dist ./web
ENV NODE_ENV=production \
  WEB_ROOT=/app/web \
  BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
USER 65532:65532
ENTRYPOINT ["/usr/local/bin/bun"]
CMD ["/app/api/index.js"]

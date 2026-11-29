# SpareKey API (Node). Build from the repository root so the web pages can be copied in:
#   docker build -f backend/sparekey-api/Dockerfile .
FROM node:22.11.0-slim
# Production by default: office setup and invitations, no email sign-in codes. Laptop-only dev mode: see README.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3100 DB_PATH=/data/sparekey.sqlite
WORKDIR /app
COPY backend/sparekey-api/package.json backend/sparekey-api/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/sparekey-api/server ./server
COPY frontend/sparekey-web ./public
RUN mkdir -p /data /app/data && chown -R node:node /data /app/data
USER node
EXPOSE 3100
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD node -e "fetch('http://127.0.0.1:3100/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]

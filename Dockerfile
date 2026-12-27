# Stage 1: Build Frontend (React + Vite)
FROM node:24-alpine AS client-builder
WORKDIR /app/client

COPY client/package.json client/package-lock.json ./
RUN npm ci

COPY client/index.html client/tsconfig.json client/vite.config.ts ./
COPY client/public ./public
COPY client/src ./src
RUN npm run build

# Stage 2: Build Backend (TypeScript)
FROM node:24-alpine AS server-builder
WORKDIR /app/server

COPY server/package.json server/package-lock.json ./
RUN npm ci --ignore-scripts

COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

# Stage 3: Single lightweight production container (no Nginx needed)
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV DB_PATH=/app/data/albionhub.db
ENV STATIC_DIR=/app/public

COPY server/package.json server/package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev && npm cache clean --force

COPY --from=server-builder /app/server/dist ./dist
COPY --from=client-builder /app/client/dist ./public
COPY watcher/albionhub-watcher.ps1 watcher/start-watcher.bat ./watcher/
RUN mkdir -p /app/data && chown -R node:node /app/data

USER node
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/health >/dev/null 2>&1 || exit 1

CMD ["node", "dist/index.js"]

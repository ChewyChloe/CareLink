# CareLink: one image serving the NestJS API and the built LINE Mini App (same origin).
# Build:  docker build --build-arg VITE_LIFF_ID=xxxx -t carelink .
# Run:    docker run --env-file backend/.env -p 3000:3000 carelink

FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ARG VITE_LIFF_ID=""
ARG VITE_OPERATOR_NAME=""
ARG VITE_OPERATOR_EMAIL=""
ENV VITE_LIFF_ID=$VITE_LIFF_ID VITE_API_BASE_URL="" VITE_OPERATOR_NAME=$VITE_OPERATOR_NAME VITE_OPERATOR_EMAIL=$VITE_OPERATOR_EMAIL
RUN npm run build

FROM node:22-slim AS backend
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:22-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=3000 STATIC_DIR=/app/public
WORKDIR /app/backend
COPY --from=backend /app/backend/node_modules ./node_modules
COPY --from=backend /app/backend/dist ./dist
COPY --from=backend /app/backend/prisma ./prisma
COPY --from=backend /app/backend/assets ./assets
COPY --from=backend /app/backend/package.json ./package.json
COPY --from=frontend /app/frontend/dist /app/public
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["tini", "--", "docker-entrypoint.sh"]
CMD ["node", "dist/main"]

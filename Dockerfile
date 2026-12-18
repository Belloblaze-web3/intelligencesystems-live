# syntax=docker/dockerfile:1
# Intelligence Systems Academy — production image (Node 22, Fastify API + static React client).

FROM node:26-bookworm-slim AS build
WORKDIR /app
ENV NODE_ENV=development
COPY package.json package-lock.json ./
COPY web/package.json web/package-lock.json ./web/
RUN npm ci --no-audit --no-fund && npm ci --prefix web --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0
# Re-import content/ on boot when its files change (Render has no shell). Override with CONTENT_SYNC_ON_BOOT=false.
ENV CONTENT_SYNC_ON_BOOT=true
WORKDIR /app
RUN groupadd --system app && useradd --system --gid app --no-create-home app
# Writable scratch dir for development-only data (e.g. the generated dev signing key).
RUN mkdir -p /app/tmp && chown app:app /app/tmp
COPY --from=build --chown=app:app /app/package.json /app/package-lock.json ./
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/migrations ./migrations
COPY --from=build --chown=app:app /app/content ./content
COPY --from=build --chown=app:app /app/public/badges ./public/badges
# Private Selar course-guide PDFs (served only after a purchase is unlocked).
COPY --from=build --chown=app:app /app/private ./private
COPY --from=build --chown=app:app /app/web/dist ./web/dist
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]

# Multi-stage production Dockerfile for MatchMind CS2
# Stage 1 installs production Node.js dependencies; Stage 2 runs with native lbzip2,
# non-root user isolation, and /api/health readiness checks.

FROM node:22-bookworm-slim AS deps

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force


FROM node:22-bookworm-slim AS runtime

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    lbzip2 \
    bzip2 \
    tini \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000 \
    APP_ROLE=all \
    QUEUE_DRIVER=memory \
    ALLOW_NATIVE_BZIP2=true \
    DEDUPE_CACHE_TTL_SEC=86400

WORKDIR /app

RUN groupadd --system --gid 10001 matchmind \
  && useradd --system --uid 10001 --gid matchmind --home-dir /app --shell /usr/sbin/nologin matchmind

COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js favicon.ico firebase-applet-config.json ./
COPY server ./server
COPY public ./public
COPY demo-extractor ./demo-extractor

RUN rm -rf ./demo-extractor/tests/fixtures/raw/*.dem* \
  && mkdir -p /app/.data /tmp/cs2-demo-jobs /tmp/cs2-match-dedupe \
  && chmod 0755 ./demo-extractor/ibzip2_fast ./demo-extractor/fast_bz2_native 2>/dev/null || true \
  && chmod -R a+rX /app \
  && chown -R matchmind:matchmind /app/.data /tmp/cs2-demo-jobs /tmp/cs2-match-dedupe

USER matchmind

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]

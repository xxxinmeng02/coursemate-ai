# The whole app in one container behind one port, for hosts that run a single image.
# Build from the repository root: docker build -f deploy/Dockerfile -t coursemate .
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web ./
# Same address as the page, so sign-in cookies work and no CORS is needed.
ENV NEXT_PUBLIC_API_URL=/api
RUN npm run build && npm prune --omit=dev

FROM python:3.12-slim-bookworm
COPY --from=caddy:2 /usr/bin/caddy /usr/local/bin/caddy
COPY --from=web /usr/local/bin/node /usr/local/bin/node

WORKDIR /srv/api
COPY services/api/requirements.txt services/api/requirements-local.txt ./
RUN pip install --no-cache-dir -r requirements.txt -r requirements-local.txt
ENV EMBEDDING_PROVIDER=local FASTEMBED_CACHE_PATH=/srv/models
# The search model ships in the image: some hosts cannot reach huggingface.co.
RUN python -c "from fastembed import TextEmbedding; TextEmbedding('sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2')"
ENV HF_HUB_OFFLINE=1
COPY services/api/alembic.ini ./
COPY services/api/alembic ./alembic
COPY services/api/demo ./demo
COPY services/api/app ./app

COPY --from=web /web/package.json /web/next.config.ts /srv/web/
COPY --from=web /web/node_modules /srv/web/node_modules
COPY --from=web /web/.next /srv/web/.next
COPY --from=web /web/public /srv/web/public

COPY deploy/Caddyfile deploy/start.sh /srv/
ENV NODE_ENV=production COOKIE_SECURE=1 PORT=7860
# Enough for a few courses, while one account cannot fill a free 1 GB database.
ENV MAX_DOCUMENTS_PER_USER=30 MAX_CHUNKS_PER_DOCUMENT=1500
EXPOSE 7860
CMD ["bash", "/srv/start.sh"]

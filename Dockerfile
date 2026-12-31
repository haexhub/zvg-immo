# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS base
WORKDIR /app
RUN corepack enable pnpm

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm run build

FROM node:22-alpine AS runner
WORKDIR /app

# poppler-utils provides pdftoppm, used by /api/zvg-thumb to render PDF previews.
# wget is used by the healthcheck.
# tesseract-ocr + language packs (one per crawled country, see COUNTRY_LANGUAGES
# in server/utils/extract/pdf-ocr.ts) read scanned Gutachten for LLM providers
# that cannot take images; `osd` detects upside-down/sideways scans. Alpine ships no modern Greek pack (only `grc`).
RUN apk add --no-cache poppler-utils wget tesseract-ocr \
    tesseract-ocr-data-eng tesseract-ocr-data-deu tesseract-ocr-data-swe \
    tesseract-ocr-data-dan tesseract-ocr-data-fin tesseract-ocr-data-fra \
    tesseract-ocr-data-ces tesseract-ocr-data-pol tesseract-ocr-data-por \
    tesseract-ocr-data-hun tesseract-ocr-data-bul tesseract-ocr-data-est \
    tesseract-ocr-data-lav tesseract-ocr-data-lit tesseract-ocr-data-slv \
    tesseract-ocr-data-isl tesseract-ocr-data-hrv tesseract-ocr-data-slk \
    tesseract-ocr-data-ron \
    tesseract-ocr-data-osd

ENV NODE_ENV=production \
    NITRO_HOST=0.0.0.0 \
    NITRO_PORT=3000

# Nitro's node-server preset bundles all runtime deps into .output, so the
# runner stage doesn't need node_modules or pnpm.
COPY --from=builder /app/.output ./.output

# Certificate links that e-arveres.mnv.hu and e-leiloes.pt fail to send.
COPY --from=builder /app/certs ./certs
ENV NODE_EXTRA_CA_CERTS=/app/certs/missing-intermediates.pem

# Not part of Nitro's bundle — server/utils/db.ts's runMigrations() reads
# these at runtime via drizzle-orm's migrator (fs.readFileSync), which
# Nitro's bundler can't see and won't pull into .output on its own.
COPY --from=builder /app/server/db/migrations ./server/db/migrations

# Cache directory — mount as a named volume in compose to persist across
# restarts. process.cwd() is /app at runtime, matching the paths in
# server/utils/geocode.ts and server/api/zvg-thumb.get.ts.
# .raw_outbox (NUXT_RAW_OUTBOX_DIR, see server/utils/raw-archive.ts) must exist
# here too: a fresh named volume only inherits node ownership when its mount
# point exists in the image, otherwise its root is root:root and every archive
# write fails with EACCES.
RUN mkdir -p /app/.cache_zvg/geocode /app/.cache_zvg/thumbs /app/.raw_outbox \
    && chown -R node:node /app

USER node
EXPOSE 3000

# Verifies BOTH the API layer (/api/regions) and the Vue/i18n SSR pipeline. The
# SSR check catches a broken server render — like the i18n regression that
# 500'd every page — which the old /api-only healthcheck missed while reporting
# "healthy". It probes /login (a tiny static SSR page) rather than "/" on
# purpose: "/" serializes the full auction list (~35 MB) into its payload, and
# rendering that every 30s would be wasteful. The CI smoke test still renders
# the real "/" once per build (see build-image.yml).
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD wget -qO- http://localhost:3000/api/regions > /dev/null 2>&1 \
        && wget -qO- http://localhost:3000/login > /dev/null 2>&1 || exit 1

CMD ["node", ".output/server/index.mjs"]

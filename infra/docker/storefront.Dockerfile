# The shop storefront's production image (F16, adr/0091 §4, docs/08
# "Vitrin imajı"): one image for every shop. Nothing shop-specific is built
# in: the backend, the origin, the publishable key and every other setting
# come from the environment at run time (apps/storefront/src/lib/env.ts);
# every page is rendered per request, so the build asks no backend.
#
#   build:  docker build -f infra/docker/storefront.Dockerfile \
#             --build-arg QT_VERSION=0.1.0 --build-arg QT_COMMIT=$(git rev-parse HEAD) .
#   run:    docker run --read-only --tmpfs /tmp:rw,nosuid,nodev,noexec,size=64m \
#             --cap-drop ALL --env-file <storefront env> <image>
#           (/tmp is the one writable path: Next's data cache, below)
#
# The only build-time choice is the theme (adr/0057, `STOREFRONT_THEME`):
# one image per theme, Atölye by default (the only one today).
#
# The same pinned Node 24 base as the backend image (Debian 13, by digest;
# Renovate bumps both).
ARG NODE_IMAGE=node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4

# ---------------------------------------------------------------------------
# pnpm as package.json's packageManager, through Node's corepack
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    HUSKY=0 \
    NEXT_TELEMETRY_DISABLED=1 \
    TURBO_TELEMETRY_DISABLED=1
RUN corepack enable

# ---------------------------------------------------------------------------
# The storefront and the workspaces it uses (ui, types, theme-atolye, config,
# sector-packs for its tests) with a lockfile cut to them: `json/`
# (manifests only, the install layer stays cached) and `full/`
FROM base AS prune
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.7 prune @qticaret/storefront --docker

# ---------------------------------------------------------------------------
# Every dependency, dev included (Next, TypeScript and Tailwind build it).
# No install scripts (pnpm-workspace.yaml allowBuilds); the images are
# served as made (`images.unoptimized`), so no sharp is needed. A slow
# registry gets ten minutes a download (Next's own package is large; the
# default minute failed twice on 2026-12-01)
FROM base AS deps
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
RUN --mount=type=cache,id=qt-pnpm-store,target=/pnpm/store \
    --mount=type=cache,id=qt-pnpm-cache,target=/root/.cache/pnpm \
    pnpm_config_fetch_timeout=600000 pnpm install --frozen-lockfile --ignore-scripts

# ---------------------------------------------------------------------------
# `next build`: the standalone server with only the files it traces
# (`output: "standalone"`). No backend, key or origin is read here: the
# settings are checked when the server starts, not when it is built
FROM deps AS build
COPY --from=prune /repo/out/full/ ./
ARG STOREFRONT_THEME=
RUN cd apps/storefront \
 && NODE_OPTIONS=--max-old-space-size=4096 STOREFRONT_THEME="${STOREFRONT_THEME}" pnpm run build
# Beside the standalone server: the client build and the faces/marks
# (`public/`), which `next build` does not copy (next.config.ts). The data
# cache (`.next/cache`, its `fetch-cache/`: a `next.revalidate` fetch such
# as the panel shortcut's) is the only folder Next writes at run time: a
# link to the /tmp tmpfs itself, so the root stays read-only. Not a folder
# under /tmp: Next makes the cache folder with `mkdir`, which fails on a
# link whose target is missing (ENOTDIR, seen 2026-12-01)
RUN cd apps/storefront \
 && cp -r .next/static .next/standalone/apps/storefront/.next/static \
 && cp -r public .next/standalone/apps/storefront/public \
 && rm -rf .next/standalone/apps/storefront/.next/cache \
 && ln -s /tmp .next/standalone/apps/storefront/.next/cache

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
# tini as PID 1 (signals, zombie reaping; SIGTERM reaches Next's graceful
# shutdown). The distribution's security fixes since the pinned base are
# taken at build. npm, npx, corepack and yarn are no part of what runs
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

WORKDIR /app
# Root owns the code; the process cannot change it
COPY --from=build /repo/apps/storefront/.next/standalone/ ./

ARG QT_VERSION=0.0.0
ARG QT_COMMIT=
ARG STOREFRONT_THEME=
LABEL org.opencontainers.image.title="qticaret-storefront" \
      org.opencontainers.image.description="Quant Ticaret shop storefront (Next.js, standalone)" \
      org.opencontainers.image.source="https://github.com/quantdijital/qticaret" \
      org.opencontainers.image.version="${QT_VERSION}" \
      org.opencontainers.image.revision="${QT_COMMIT}" \
      com.quantticaret.storefront.theme="${STOREFRONT_THEME:-atolye}"

# Deployed by default. Everything a shop needs beyond this comes from its
# environment (apps/storefront/env.example; checked at start, lib/env.ts).
# HOSTNAME: Next's standalone server listens on it (every interface; the
# container's network decides who reaches it)
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    RELEASE=${QT_COMMIT} \
    PORT=8000 \
    HOSTNAME=0.0.0.0

WORKDIR /app/apps/storefront
USER node
EXPOSE 8000
# A file of the storefront's own (`app/icon.svg`): the proxy answers it
# without asking the backend, so a backend restart does not mark the
# storefront unhealthy; a bad setting still fails it (the proxy reads them)
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8000)+'/icon.svg').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]

# The shop backend's production image (F16, adr/0091 §2, docs/08 "Üretim
# imajı"): one image for every shop and both roles. Config comes only from
# the environment at run time; nothing shop-specific is built in.
#
#   build:   docker build -f infra/docker/backend.Dockerfile \
#              --build-arg QT_VERSION=0.1.0 --build-arg QT_COMMIT=$(git rev-parse HEAD) .
#   server:  docker run --env-file <shop env> <image>            (medusa start)
#   worker:  ... -e MEDUSA_WORKER_MODE=worker <image>
#   migrate: ... <image> medusa db:migrate --execute-safe-links
#   command: ... <image> medusa exec ./src/scripts/order-count.js
#
# Debian 13 (trixie): its ffmpeg is 7.x with libx264 and libvpx (adr/0069;
# Ubuntu 24.04 and Debian 12 ship 6.x / 5.x). Pinned by digest; Renovate
# bumps it. Node 24 as .nvmrc.
ARG NODE_IMAGE=node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4

# ---------------------------------------------------------------------------
# pnpm as package.json's packageManager, through Node's corepack
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    HUSKY=0 \
    MEDUSA_DISABLE_TELEMETRY=true \
    TURBO_TELEMETRY_DISABLED=1
RUN corepack enable

# ---------------------------------------------------------------------------
# The backend and the workspaces it uses (server-kit, types, sector-packs,
# config, testing) with a lockfile cut to them: `json/` (manifests only, the
# install layer stays cached while no manifest changes) and `full/`
FROM base AS prune
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.7 prune @qticaret/backend --docker

# ---------------------------------------------------------------------------
# Every dependency, dev included: the one download (the store and pnpm's
# metadata are cache mounts the production install below reads). No install
# scripts: none is allowed anyway (pnpm-workspace.yaml allowBuilds), and the
# root's `prepare` (husky) has no place in an image
FROM base AS deps
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
RUN --mount=type=cache,id=qt-pnpm-store,target=/pnpm/store \
    --mount=type=cache,id=qt-pnpm-cache,target=/root/.cache/pnpm \
    pnpm install --frozen-lockfile --ignore-scripts

# ---------------------------------------------------------------------------
# Build: the shared packages' compiled copies (`qt-compiled`, adr/0061 Ek
# C10), then `medusa build`
FROM deps AS build
COPY --from=prune /repo/out/full/ ./
COPY scripts/stamp-release.mjs scripts/stamp-release.mjs
# `medusa build` reads medusa-config, whose env schema needs well-formed
# values: build-time placeholders, never a shop's (nothing connects at
# build). Medusa's CLI runs a build as development when NODE_ENV is unset,
# as in CI. The default heap runs out during the type build.
# turbo called directly and each package's `pnpm run build` without pnpm 11's
# dependency check: it re-verifies the lockfile against the registry (one
# request per package, ~1450), which stalled the build for over half an
# hour on a slow registry; `deps` above installed everything already
RUN pnpm_config_verify_deps_before_run=false \
    NODE_OPTIONS=--max-old-space-size=6144 \
    DATABASE_URL=postgres://build@localhost:5432/build \
    STORE_CORS=http://localhost:8000 \
    ADMIN_CORS=http://localhost:9000 \
    AUTH_CORS=http://localhost:9000 \
    JWT_SECRET=image-build-placeholder-not-a-secret \
    COOKIE_SECRET=image-build-placeholder-not-a-secret-2 \
    PII_ENCRYPTION_KEY=0000000000000000000000000000000000000000000000000000000000000000 \
    PII_HASH_KEY=1111111111111111111111111111111111111111111111111111111111111111 \
    ./node_modules/.bin/turbo run build --filter=@qticaret/backend
# What this image is (adr/0061 §5.4, Ek C13): release.json beside the
# compiled server, read by the shop's usage report. Without a commit the
# file is left out and the shop reports itself as unknown.
ARG QT_VERSION=0.0.0
ARG QT_COMMIT=
# The compiled integration tests are no part of what runs.
RUN cd apps/backend \
 && RELEASE_VERSION="${QT_VERSION}" RELEASE_COMMIT="${QT_COMMIT}" node ../../scripts/stamp-release.mjs \
 && rm -rf .medusa/server/integration-tests

# ---------------------------------------------------------------------------
# Production dependencies only, for the backend and its workspaces; after
# `deps` (the manifests come from it), so from the store it filled
FROM base AS prod-deps
WORKDIR /app
COPY --from=deps /repo/package.json /repo/pnpm-lock.yaml /repo/pnpm-workspace.yaml ./
COPY --from=deps /repo/patches/ patches/
COPY --from=prune /repo/out/json/apps/ apps/
COPY --from=prune /repo/out/json/packages/ packages/
RUN --mount=type=cache,id=qt-pnpm-store,target=/pnpm/store \
    --mount=type=cache,id=qt-pnpm-cache,target=/root/.cache/pnpm \
    pnpm install --frozen-lockfile --prefer-offline --ignore-scripts --prod --filter "@qticaret/backend..."

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
# ffmpeg/ffprobe for product videos (adr/0069), tini as PID 1 (signals,
# zombie reaping; SIGTERM reaches Medusa for its graceful shutdown). The
# distribution's security fixes since the pinned base are taken at build.
# npm, npx, corepack and yarn of the Node image are no part of what runs:
# removed (fewer packages to patch; Trivy listed npm's own undici)
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends ffmpeg tini \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

WORKDIR /app
COPY --from=prod-deps /app/ ./
COPY --from=build /repo/apps/backend/.medusa/server/ apps/backend/.medusa/server/
COPY --from=build /repo/packages/server-kit/dist/ packages/server-kit/dist/
COPY --from=build /repo/packages/types/dist/ packages/types/dist/
COPY --from=build /repo/packages/sector-packs/dist/ packages/sector-packs/dist/
# The sector packs are data the loader reads at run time, never compiled (C12)
COPY --from=build /repo/packages/sector-packs/packs/ packages/sector-packs/packs/
# The compiled server runs from its own folder and resolves the backend's
# dependencies through it, as the local provisioner links them (adr/0061 Ek C10)
RUN ln -s ../../node_modules apps/backend/.medusa/server/node_modules

ARG QT_VERSION=0.0.0
ARG QT_COMMIT=
LABEL org.opencontainers.image.title="qticaret-backend" \
      org.opencontainers.image.description="Quant Ticaret shop backend (Medusa v2): server, worker and tenant commands" \
      org.opencontainers.image.source="https://github.com/quantdijital/qticaret" \
      org.opencontainers.image.version="${QT_VERSION}" \
      org.opencontainers.image.revision="${QT_COMMIT}"

# Deployed by default: NODE_ENV production (Medusa's CLI would otherwise run
# db:migrate and exec as development, which relaxes the env schema); the
# shared packages' compiled copies; the image's ffmpeg by absolute path.
# Everything a shop needs beyond this comes from its environment
# (apps/backend/env.example, infra/docker/env.example).
ENV NODE_ENV=production \
    NODE_OPTIONS=--conditions=qt-compiled \
    MEDUSA_DISABLE_TELEMETRY=true \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    FFPROBE_PATH=/usr/bin/ffprobe \
    RELEASE=${QT_COMMIT} \
    PORT=9000 \
    PATH=/app/apps/backend/node_modules/.bin:$PATH

WORKDIR /app/apps/backend/.medusa/server
# Root owns the code; the process cannot change it. /tmp stays writable
# (video work, adr/0069)
USER node
EXPOSE 9000
# Medusa answers /health in every worker mode
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||9000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["medusa", "start"]

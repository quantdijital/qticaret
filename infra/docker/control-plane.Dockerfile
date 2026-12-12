# The control plane's production image (F16, adr/0061, adr/0091): the
# Medusa app in apps/control-plane, with what its Docker provisioner and
# backups call: the `docker` CLI (it talks to the Docker API proxy of
# compose.prod.yml, never a mounted socket), `pg_dump`/`psql` and `age`
# (infra/backup/backup.sh, copied in). Its panel (apps/control-plane-panel)
# is a static build nginx serves; it is not in this image.
#
#   build:   docker build -f infra/docker/control-plane.Dockerfile \
#              --build-arg QT_VERSION=0.1.0 --build-arg QT_COMMIT=$(git rev-parse HEAD) .
#            (BuildKit: `docker buildx` or `docker compose build`)
#   run:     compose.prod.yml's `control-plane` (medusa start on 9100)
#   migrate: docker compose ... run --rm control-plane medusa db:migrate --skip-scripts --execute-safe-links
#
# Same base as the backend image (Debian 13, pinned by digest; Renovate bumps it).
ARG NODE_IMAGE=node:24.22.3-trixie-slim@sha256:4d00acb4bcc42c454c4eb801526f7ad7f772ea3bd4fd168c5cc2e384abcbb9d4
# The Docker CLI only (the provisioner needs 25+ for `--network name=…,alias=…`)
ARG DOCKER_CLI_IMAGE=docker:29.1.3-cli@sha256:4fa0ee1f3a7e4354c4ea34558b6d4ee32859baf4973d4c8ccc8e7fe3dd730c04

FROM ${DOCKER_CLI_IMAGE} AS docker-cli

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    HUSKY=0 \
    MEDUSA_DISABLE_TELEMETRY=true \
    TURBO_TELEMETRY_DISABLED=1
RUN corepack enable

# ---------------------------------------------------------------------------
FROM base AS prune
WORKDIR /repo
COPY . .
RUN pnpm dlx turbo@2.11.7 prune @qticaret/control-plane --docker

# ---------------------------------------------------------------------------
FROM base AS deps
WORKDIR /repo
COPY --from=prune /repo/out/json/ ./
RUN --mount=type=cache,id=qt-pnpm-store,target=/pnpm/store \
    --mount=type=cache,id=qt-pnpm-cache,target=/root/.cache/pnpm \
    pnpm install --frozen-lockfile --ignore-scripts

# ---------------------------------------------------------------------------
# `medusa build` reads medusa-config, whose env schema needs well-formed
# values: build-time placeholders, never the server's (nothing connects at
# build). The recipient is the example public key of age's own README.
FROM deps AS build
COPY --from=prune /repo/out/full/ ./
# turbo called directly and each package's `pnpm run build` without pnpm 11's
# dependency check: it re-verifies the lockfile against the registry (one
# request per package, ~1450), which stalled the build for over half an
# hour on a slow registry; `deps` above installed everything already
RUN pnpm_config_verify_deps_before_run=false \
    NODE_OPTIONS=--max-old-space-size=4096 \
    NODE_ENV=development \
    DATABASE_URL=postgres://build@localhost:5432/build \
    ADMIN_CORS=http://localhost:5174 \
    AUTH_CORS=http://localhost:5174 \
    JWT_SECRET=image-build-placeholder-not-a-secret \
    COOKIE_SECRET=image-build-placeholder-not-a-secret-2 \
    CP_HASH_KEY=0000000000000000000000000000000000000000000000000000000000000000 \
    AUTH_MFA_ENCRYPTION_KEY=1111111111111111111111111111111111111111111111111111111111111111 \
    CP_MASTER_KEY=2222222222222222222222222222222222222222222222222222222222222222 \
    CP_ESCROW_RECIPIENTS=age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p \
    PLATFORM_DOMAIN=localhost \
    CP_PANEL_URL=http://localhost:5174 \
    ./node_modules/.bin/turbo run build --filter=@qticaret/control-plane \
 && rm -rf apps/control-plane/.medusa/server/integration-tests

# ---------------------------------------------------------------------------
FROM base AS prod-deps
WORKDIR /app
COPY --from=deps /repo/package.json /repo/pnpm-lock.yaml /repo/pnpm-workspace.yaml ./
COPY --from=deps /repo/patches/ patches/
COPY --from=prune /repo/out/json/apps/ apps/
COPY --from=prune /repo/out/json/packages/ packages/
RUN --mount=type=cache,id=qt-pnpm-store,target=/pnpm/store \
    --mount=type=cache,id=qt-pnpm-cache,target=/root/.cache/pnpm \
    pnpm install --frozen-lockfile --prefer-offline --ignore-scripts --prod --filter "@qticaret/control-plane..."

# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
# pg_dump/pg_restore/psql of the server's own major version, from the
# PostgreSQL project's apt repository: Debian 13's client is 17, whose dumps
# a 16 server refuses to restore (`SET transaction_timeout`, found in the
# 2026-11-30 restore drill). Change PG_MAJOR with the server's image.
# age for the encrypted backups, tini as PID 1. npm and friends are no part
# of what runs.
ARG PG_MAJOR=16
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends postgresql-common age tini ca-certificates \
 && /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y \
 && apt-get install -y --no-install-recommends "postgresql-client-${PG_MAJOR}" \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker

WORKDIR /app
COPY --from=prod-deps /app/ ./
COPY --from=build /repo/apps/control-plane/.medusa/server/ apps/control-plane/.medusa/server/
COPY --from=build /repo/packages/server-kit/dist/ packages/server-kit/dist/
COPY --from=build /repo/packages/types/dist/ packages/types/dist/
COPY --from=build /repo/packages/sector-packs/dist/ packages/sector-packs/dist/
COPY --from=build /repo/packages/sector-packs/packs/ packages/sector-packs/packs/
COPY infra/backup/backup.sh infra/backup/backup.sh
RUN ln -s ../../node_modules apps/control-plane/.medusa/server/node_modules \
 && mkdir -p /var/lib/qt-control-plane /var/lib/qt-edge-maps \
 && chown node:node /var/lib/qt-control-plane /var/lib/qt-edge-maps

ARG QT_VERSION=0.0.0
ARG QT_COMMIT=
# Its own release (lib/fleet/control-plane-release.ts reads the compiled
# server's package.json): a shop's upgrade is refused unless its target is
# not newer than this (adr/0061 Ek C21, `release_ahead_of_control_plane`),
# and an unstamped 0.0.0 refuses every real release.
RUN node -e 'const f="apps/control-plane/.medusa/server/package.json";const fs=require("fs");const p=JSON.parse(fs.readFileSync(f,"utf8"));p.version=process.argv[1];fs.writeFileSync(f,JSON.stringify(p,null,2)+"\n")' "${QT_VERSION}"
LABEL org.opencontainers.image.title="qticaret-control-plane" \
      org.opencontainers.image.description="Quant Ticaret control plane (Medusa v2): shops, plans, provisioning" \
      org.opencontainers.image.source="https://github.com/quantdijital/qticaret" \
      org.opencontainers.image.version="${QT_VERSION}" \
      org.opencontainers.image.revision="${QT_COMMIT}"

ENV NODE_ENV=production \
    NODE_OPTIONS=--conditions=qt-compiled \
    MEDUSA_DISABLE_TELEMETRY=true \
    RELEASE=${QT_COMMIT} \
    PORT=9100 \
    PATH=/app/apps/control-plane/node_modules/.bin:$PATH

WORKDIR /app/apps/control-plane/.medusa/server
# Root owns the code; the process cannot change it. Its state (the shops'
# env files, logs, backups) is the volume at /var/lib/qt-control-plane
USER node
EXPOSE 9100
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||9100)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["medusa", "start"]

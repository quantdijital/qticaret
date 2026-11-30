import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { SLUG_PATTERN } from "../../tenants/slug"
import { ProvisioningError } from "../provisioner"

/**
 * Where a local shop lives (adr/0061 §6.3, Ek C10):
 *
 * - `infra/tenants/local/<slug>/` (0700, git-ignored): `.env` (0600, its
 *   runtime secrets and settings), `backend.pid`, `panel.pid`,
 *   `storefront.pid`, `logs/`
 * - `apps/storefront/.shops/<slug>/` (git-ignored): the shop's storefront's
 *   Next output (`next/`) and the tsconfig it runs with (development: `next
 *   dev` of `apps/storefront`, Ek 2026-11-29). Inside the storefront's
 *   folder, as Node resolves Next's own modules from its output there, and
 *   outside Next's output, which Turbopack does not read files from
 * - `…/<slug>/server/`: the shop's working directory. It links to the
 *   compiled backend (`apps/backend/.medusa/server`: `medusa-config.js`,
 *   `src`, …) and the backend's `node_modules`, and holds its own
 *   `static/`, where Medusa's local file provider keeps its uploads. Its own
 *   directory also means no `.env` of the main development shop is read.
 */

/** The repository's root: the nearest folder above `start` with `pnpm-workspace.yaml`. */
export function repoRoot(start: string = process.cwd()): string {
  let dir = start
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) {
      return dir
    }
    const parent = dirname(dir)
    if (parent === dir) {
      throw new ProvisioningError("provisioning.repo_unknown")
    }
    dir = parent
  }
}

export interface ShopLayout {
  dir: string
  envFile: string
  pidFile: string
  /** Its background worker's pid, when the shop runs split (`CP_LOCAL_SHOP_SPLIT`, adr/0091 §5). */
  workerPidFile: string
  /** The shop's panel's pid (development: its Vite dev server, Ek 2026-11-28). */
  panelPidFile: string
  logDir: string
  serverDir: string
  staticDir: string
  /**
   * Its backups (audit 3.2): `infra/tenants/backups/<slug>/` (0700,
   * git-ignored), outside the shop's folder so removing a shop keeps them;
   * the recipients file one level up.
   */
  backupDir: string
  backupRecipients: string
  /** `infra/backup/backup.sh`. */
  backupScript: string
  /** The compiled backend every local shop runs. */
  backendDir: string
  backendModules: string
  /** Medusa's CLI, run with Node (no shell, no `npx`). */
  cli: string
  /** The panel's sources and Vite's CLI, run with Node: one panel for every local shop. */
  panelDir: string
  panelVite: string
  /** The shop's storefront's pid (development: its `next dev`, Ek 2026-11-29). */
  storefrontPidFile: string
  /** The storefront's sources and Next's CLI, run with Node: one storefront app for every local shop. */
  storefrontDir: string
  storefrontNext: string
  /** The shop's own storefront folder: its Next output and tsconfig. */
  storefrontShopDir: string
  /** Its Next output (`distDir`), so its dev server never meets another's lock. */
  storefrontBuildDir: string
  /** The tsconfig its Next reads and may rewrite: the shop's, never the tracked one. */
  storefrontTsconfig: string
  /**
   * What the shop runs, built, beside the sources it was built from: the
   * backend and the shared packages' copies it loads (`qt-compiled`). A
   * source newer than its build is a stale build (review, build safety).
   */
  builds: readonly { source: string; built: string }[]
}

/** The shop's paths; its slug checked again first, as it names folders. */
export function layoutOf(slug: string, root: string = repoRoot()): ShopLayout {
  if (!SLUG_PATTERN.test(slug)) {
    throw new ProvisioningError("provisioning.slug_invalid")
  }
  const dir = join(root, "infra", "tenants", "local", slug)
  const backend = join(root, "apps", "backend")
  const serverDir = join(dir, "server")
  return {
    dir,
    envFile: join(dir, ".env"),
    pidFile: join(dir, "backend.pid"),
    workerPidFile: join(dir, "worker.pid"),
    panelPidFile: join(dir, "panel.pid"),
    logDir: join(dir, "logs"),
    serverDir,
    staticDir: join(serverDir, "static"),
    backupDir: join(root, "infra", "tenants", "backups", slug),
    backupRecipients: join(root, "infra", "tenants", "backups", "recipients.txt"),
    backupScript: join(root, "infra", "backup", "backup.sh"),
    backendDir: join(backend, ".medusa", "server"),
    backendModules: join(backend, "node_modules"),
    cli: join(backend, "node_modules", "@medusajs", "cli", "cli.js"),
    panelDir: join(root, "apps", "panel"),
    panelVite: join(root, "apps", "panel", "node_modules", "vite", "bin", "vite.js"),
    storefrontPidFile: join(dir, "storefront.pid"),
    storefrontDir: join(root, "apps", "storefront"),
    storefrontNext: join(root, "apps", "storefront", "node_modules", "next", "dist", "bin", "next"),
    storefrontShopDir: join(root, "apps", "storefront", ".shops", slug),
    storefrontBuildDir: join(root, "apps", "storefront", ".shops", slug, "next"),
    storefrontTsconfig: join(root, "apps", "storefront", ".shops", slug, "tsconfig.json"),
    builds: [
      {
        source: join(backend, "src"),
        built: join(backend, ".medusa", "server", "medusa-config.js"),
      },
      {
        source: join(root, "packages", "server-kit", "src"),
        built: join(root, "packages", "server-kit", "dist", "index.js"),
      },
      {
        source: join(root, "packages", "types", "src", "control-plane"),
        built: join(root, "packages", "types", "dist", "control-plane", "index.js"),
      },
      // adr/0079 §4: the panel's map, searched by the assistant
      {
        source: join(root, "packages", "types", "src", "panel-map"),
        built: join(root, "packages", "types", "dist", "panel-map", "index.js"),
      },
      // C12: the packs' loader; the packs are data it reads from `packs/`, never built
      {
        source: join(root, "packages", "sector-packs", "src"),
        built: join(root, "packages", "sector-packs", "dist", "index.js"),
      },
    ],
  }
}

/** The database and role of a shop: `qt_tenant_<slug>`, hyphens as underscores (§6.3). */
export const databaseNameOf = (slug: string): string => {
  if (!SLUG_PATTERN.test(slug)) {
    throw new ProvisioningError("provisioning.slug_invalid")
  }
  return `qt_tenant_${slug.replace(/-/g, "_")}`
}

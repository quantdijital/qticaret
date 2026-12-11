import { existsSync } from "node:fs"
import { lstat, mkdir, readFile, readdir, readlink, rm, symlink } from "node:fs/promises"
import { join } from "node:path"
import type { RuntimeSecrets } from "../../vault/tenant-secrets"
import { ProvisioningError } from "../provisioner"
import type { RoleLimits } from "../role-limits"
import type {
  BackupSummary,
  BuiltRelease,
  CommandResult,
  HealthResult,
  ProvisionTarget,
  TenantCommand,
  TenantProvisioner,
} from "../provisioner"
import { localAdminUrlProblem } from "./admin-url"
import { removeBackupDir, runBackup, sweepStalePassDirs } from "./backup"
import { assertFreshBuilds } from "./build-check"
import { COMMAND_TIMEOUT_MS, argvOf, runCommand, stdinOf } from "./commands"
import * as database from "./database"
import { directDatabaseEnv, runtimeDatabaseEnv } from "./database-urls"
import { composeEnv, databasePasswordOf, ownEnvFile, shopRedisUrl, writeEnvFile } from "./env-file"
import type { LocalSettings } from "./env-file"
import { databaseNameOf, layoutOf, repoRoot } from "./layout"
import type { ShopLayout } from "./layout"
import { startCompanions, stopCompanions } from "./companions"
import { healthOf, isPortFree } from "./process"
import { SPLIT_COMMAND_ENV, pairState, pairUp, startPair, stopPair } from "./shop-processes"
import { localPanelOrigin, localStorefrontOrigin } from "./storefront"
import { platformShopEnv } from "../docker/shop-env"

export interface LocalProvisionerOptions {
  nodeEnv: string | undefined
  /** `CP_LOCAL_PG_ADMIN_URL`. */
  adminUrl: string
  /** The control plane's own Redis; shops get another logical database on it. */
  redisUrl: string | null
  mailpitUrl: string | null
  controlPlaneUrl: string
  /** `STAFF_APP_ORIGINS` (adr/0094 Ek): given to every shop at each start; null or omitted: none. */
  staffAppOrigins?: string | null
  /** `CP_ESCROW_RECIPIENTS`: the age public keys backups are encrypted to (audit 3.2). */
  backupRecipients?: readonly string[]
  /** `CP_LOCAL_PG_EXEC`: how the backup script reaches the dev Postgres's tools, when set. */
  pgExec?: string | null
  /** `CP_LOCAL_PG_POOLER`: the running shops connect through it (`host:port`); commands never. */
  pooler?: string | null
  /** The shop roles' connection limit and timeouts (adr/0091 §5); today's role when omitted. */
  roleLimits?: RoleLimits
  /** `CP_LOCAL_SHOP_SPLIT=on`: each shop as server + worker (shop-processes.ts). */
  split?: boolean
  root?: string
}

// Never a link into the backend: what a shop keeps for itself
const OWN_ENTRIES = new Set(["static", "node_modules"])

/**
 * The developer's machine's provisioner (adr/0061 §6.3, Ek C10): a real
 * shop in the dev Postgres, its secrets in a 0600 env file, the compiled
 * backend started as its own process on a port in 9200–9299. Refused
 * outside `NODE_ENV=development` and for a Postgres not on this machine.
 * A store, folder or database marked with another shop's id, or with
 * none, is never used or removed (review L1: `provisioning.foreign_shop`).
 */
export class LocalProvisioner implements TenantProvisioner {
  readonly kind = "local" as const
  readonly fixedPort = null
  private readonly root: string
  private readonly settings: LocalSettings

  constructor(private readonly options: LocalProvisionerOptions) {
    if (options.nodeEnv !== "development") {
      throw new ProvisioningError("provisioning.local_development_only")
    }
    const problem = localAdminUrlProblem(options.adminUrl)
    if (problem) {
      throw new ProvisioningError("provisioning.local_database_elsewhere")
    }
    this.root = options.root ?? repoRoot()
    // Review L1: a crash's leftover password files, at the control plane's start
    void sweepStalePassDirs().catch(() => undefined)
    this.settings = {
      pg_host: new URL(options.adminUrl).host,
      redis_url: options.redisUrl ? shopRedisUrl(options.redisUrl) : null,
      mailpit_url: options.mailpitUrl,
      control_plane_url: options.controlPlaneUrl,
    }
  }

  private layout(t: ProvisionTarget): ShopLayout {
    return layoutOf(t.slug, this.root)
  }

  /** The shop's env from its store; refused when there is none or it is another shop's. */
  private async shopEnv(layout: ShopLayout, t: ProvisionTarget): Promise<Record<string, string>> {
    const env = await ownEnvFile(layout.envFile, t.tenant_id)
    if (!env) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    return env
  }

  /**
   * What a shop's process gets: its own env, its own storefront (Ek
   * 2026-11-29: set here, so a shop whose store was written before has it
   * too) and its own address, a path and a home, the compiled packages' condition. The running
   * shop gets the runtime URL (the pooler's, when one is named); a command
   * the direct URL with the role's timeouts off for its own session
   * (database-urls.ts), which the running shop never gets.
   */
  private async processEnv(layout: ShopLayout, t: ProvisionTarget, use: "runtime" | "direct") {
    const storefront = localStorefrontOrigin(t.port)
    const env = await this.shopEnv(layout, t)
    return {
      ...(use === "runtime"
        ? runtimeDatabaseEnv(env, this.options.pooler ?? null)
        : { ...directDatabaseEnv(env), ...(this.options.split ? SPLIT_COMMAND_ENV : {}) }),
      STORE_CORS: storefront,
      STOREFRONT_ORIGIN: storefront,
      // Its own address in its files' URLs and its own panel in its staff's
      // links (env-file.ts), set here too so a shop whose store was written
      // without them gets them at its next start
      BACKEND_URL: `http://localhost:${String(t.port)}`,
      PANEL_URL: localPanelOrigin(t.port),
      // adr/0094 Ek 2026-12-11: the staff app's origins, as a Docker shop's (docker/shop-env.ts)
      ...platformShopEnv(this.options.staffAppOrigins ?? null),
      PATH: process.env["PATH"] ?? "/usr/bin:/bin",
      HOME: process.env["HOME"] ?? layout.dir,
      // The compiled backend loads the shared packages' dist (Ek C10), no ts-node needed
      NODE_OPTIONS: "--conditions=qt-compiled",
    }
  }

  /**
   * The shop's working folder: links into the compiled backend, its own
   * uploads. Refused while any build is missing or older than its sources.
   */
  private async prepareServer(layout: ShopLayout): Promise<void> {
    if (!existsSync(layout.cli)) {
      throw new ProvisioningError("provisioning.backend_not_built")
    }
    await assertFreshBuilds(layout.builds)
    await mkdir(layout.staticDir, { recursive: true, mode: 0o700 })
    const links = (await readdir(layout.backendDir))
      .filter((entry) => !OWN_ENTRIES.has(entry) && !entry.startsWith(".env"))
      .map((entry) => [entry, join(layout.backendDir, entry)] as const)
    for (const [entry, target] of [...links, ["node_modules", layout.backendModules] as const]) {
      const path = join(layout.serverDir, entry)
      const current = await lstat(path).catch(() => null)
      if (current?.isSymbolicLink() && (await readlink(path)) === target) {
        continue
      }
      if (current) {
        await rm(path, { recursive: false, force: true })
      }
      await symlink(target, path)
    }
  }

  async ensureDatabase(t: ProvisionTarget): Promise<{ created: boolean }> {
    const password = databasePasswordOf(await this.shopEnv(this.layout(t), t))
    if (!password) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    const made = await database.ensureDatabase(
      this.options.adminUrl,
      databaseNameOf(t.slug),
      password,
      t.tenant_id,
      this.options.roleLimits
    )
    return { created: made.database }
  }

  async dropDatabase(t: ProvisionTarget): Promise<void> {
    await database.dropDatabase(this.options.adminUrl, databaseNameOf(t.slug), t.tenant_id)
  }

  /** A new store only: a folder already there (any shop's, or none's) is not written into. */
  async writeRuntimeSecrets(t: ProvisionTarget, secrets: RuntimeSecrets): Promise<void> {
    const layout = this.layout(t)
    if (await lstat(layout.dir).catch(() => null)) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    await writeEnvFile(layout.envFile, composeEnv(t, secrets.values, this.settings))
  }

  /**
   * The store and the shop's folder with it: only this shop's (its store
   * names it), and not while a process of it runs.
   */
  async removeRuntimeSecrets(t: ProvisionTarget): Promise<void> {
    const layout = this.layout(t)
    if (!(await lstat(layout.dir).catch(() => null))) {
      return
    }
    if (!(await ownEnvFile(layout.envFile, t.tenant_id))) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    const pair = await pairState(layout, t.port)
    if (pair.server || pair.worker) {
      throw new ProvisioningError("provisioning.shop_running")
    }
    // Its panel and storefront keep nothing secret of the shop's: stopped, so no process
    // outlives the folder
    await stopCompanions(layout, t.port)
    await rm(layout.dir, { recursive: true, force: true })
    await rm(layout.storefrontShopDir, { recursive: true, force: true })
  }

  async runTenantCommand(t: ProvisionTarget, cmd: TenantCommand): Promise<CommandResult> {
    const layout = this.layout(t)
    const args = argvOf(cmd)
    const stdin = stdinOf(cmd)
    const env = await this.processEnv(layout, t, "direct")
    await this.prepareServer(layout)
    return await runCommand({
      cli: layout.cli,
      cwd: layout.serverDir,
      env,
      args,
      ...(stdin === null ? {} : { stdin }),
      timeoutMs: COMMAND_TIMEOUT_MS[cmd.name],
      // The owner's invitation token is in that output, the profile's values may be in an
      // error's: kept nowhere
      logFile:
        cmd.name === "invite-owner" || cmd.name === "apply-profile"
          ? null
          : join(layout.logDir, "commands.log"),
    })
  }

  /**
   * The backend (and its worker when split, both together), then beside it its panel (port + 1000, Ek 2026-11-28,
   * Karar 8) and its storefront (port + 2000, Ek 2026-11-29), each a
   * convenience that leaves the start as it is when it cannot come up.
   */
  async start(t: ProvisionTarget): Promise<void> {
    const layout = this.layout(t)
    const split = this.options.split ?? false
    if (!(await pairUp(layout, t.port, split))) {
      const env = await this.processEnv(layout, t, "runtime")
      await this.prepareServer(layout)
      await startPair(layout, t.port, env, split)
    }
    await startCompanions(layout, t.port, await this.shopEnv(layout, t))
  }

  async stop(t: ProvisionTarget): Promise<void> {
    const layout = this.layout(t)
    await stopCompanions(layout, t.port)
    await stopPair(layout, t.port)
  }

  async probe(t: ProvisionTarget): Promise<HealthResult> {
    const layout = this.layout(t)
    const secrets = (await ownEnvFile(layout.envFile, t.tenant_id)) !== null
    const pair = await pairState(layout, t.port)
    // Split, both must be up; `/health` is the server's (the worker loads no route)
    const running = pair.server && (!this.options.split || pair.worker)
    // Another process on the port is not this shop: its answer is not asked
    const health = running ? await healthOf(t.port) : { status: null, latency_ms: null }
    return { secrets, running, healthy: health.status === 200, ...health }
  }

  /**
   * Audit 3.2: `infra/backup/backup.sh` on the shop's database and uploads,
   * into `infra/tenants/backups/<slug>/`. Only this shop's (its store names
   * it): a database another shop's store points at is never read here.
   */
  async backup(t: ProvisionTarget): Promise<BackupSummary> {
    const layout = this.layout(t)
    await this.shopEnv(layout, t)
    return await runBackup({
      script: layout.backupScript,
      database: databaseNameOf(t.slug),
      outDir: layout.backupDir,
      tenantId: t.tenant_id,
      recipientsFile: layout.backupRecipients,
      recipients: this.options.backupRecipients ?? [],
      filesDir: existsSync(layout.staticDir) ? layout.staticDir : null,
      adminUrl: this.options.adminUrl,
      pgExec: this.options.pgExec ?? null,
      logFile: join(layout.logDir, "backup.log"),
    })
  }

  /** F16.11: the shop's backups' folder, under the backups' lock (no backup runs meanwhile). */
  async removeBackups(t: ProvisionTarget): Promise<void> {
    const layout = this.layout(t)
    await removeBackupDir(layout.backupDir, layout.backupRecipients, {
      tenantId: t.tenant_id,
      database: databaseNameOf(t.slug),
    })
  }

  /**
   * Audit 3.1: every local shop runs the one compiled backend, so the
   * release it would start on is that build's stamp (`release.json`,
   * written by the backend's build); null when there is none.
   */
  async availableRelease(t: ProvisionTarget): Promise<BuiltRelease | null> {
    const layout = this.layout(t)
    try {
      const stamp = JSON.parse(
        await readFile(join(layout.backendDir, "release.json"), "utf8")
      ) as Partial<BuiltRelease>
      return typeof stamp.version === "string" && typeof stamp.commit === "string"
        ? { version: stamp.version, commit: stamp.commit }
        : null
    } catch {
      return null
    }
  }

  /** Nothing on this machine listens on it. */
  portUsable(port: number): Promise<boolean> {
    return isPortFree(port)
  }

  /** This machine's port (adr/0061 §6.3). */
  apiBaseUrl(t: ProvisionTarget): string {
    return `http://localhost:${String(t.port)}`
  }
}

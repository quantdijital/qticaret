import { isAbsolute, join } from "node:path"
import type { RuntimeSecrets } from "../../vault/tenant-secrets"
import {
  dockerAdminUrlProblem,
  dockerRedisAdminUrlProblem,
  internalHostPortProblem,
} from "../docker-env"
import { ProvisioningError } from "../provisioner"
import type {
  BackupSummary,
  BuiltRelease,
  CommandResult,
  HealthResult,
  ImageControl,
  ProvisionTarget,
  ShopImages,
  TenantCommand,
  TenantProvisioner,
} from "../provisioner"
import { PRODUCTION_ROLE_LIMITS } from "../role-limits"
import type { RoleLimits } from "../role-limits"
import { removeBackupDir, runBackup } from "../local/backup"
import { argvOf } from "../local/commands"
import * as database from "../local/database"
import { databasePasswordOf } from "../local/env-file"
import { countedLines, daemonDebugArgs, idsByLabelsArgs, imageLabelsArgs } from "./args"
import { DEFAULT_LIMITS } from "./limits"
import type { ShopLimits } from "./limits"
import { releaseOfLabels, runShopCommand } from "./command-run"
import { docker, dockerOk } from "./docker-cli"
import { dockerImageControl, heldImage, registryOf, runningImages } from "./images"
import {
  LABELS,
  MANAGED_BY,
  aliasOf,
  codeAliasOf,
  codeWebAliasOf,
  dockerShopOf,
  webAliasOf,
  imageRefProblem,
  networkNameProblem,
  zoneProblem,
} from "./names"
import type { DockerShop } from "./names"
import { ShopObjectStore } from "./object-store"
import type { ObjectStoreHttp } from "./object-store"
import { ShopRedisAcl, redisPasswordOf } from "./redis-acl"
import type { AdminRedisFactory } from "./redis-acl"
import type { ShopLayout } from "./run-args"
import {
  allRunning,
  ensureEventsRedis,
  eventsRedisUrl,
  healthAt,
  ownedContainers,
  removeShopResources,
  startShop,
  stopShop,
} from "./runtime"
import type { Runtime } from "./runtime"
import { withShopLock } from "./shop-lock"
import { POSTGRES_SHOP_ROLES } from "./shop-roles"
import type { ShopRoles } from "./shop-roles"
import { composeDockerStore, platformShopEnv, publicDomainProblem } from "./shop-env"
import { DockerStore } from "./store"
import { BACKEND_WAIT_MS, WEB_WAIT_MS, askStorefrontKey, httpStatus, startWeb } from "./web"
import type { StatusOf } from "./web"

export interface DockerProvisionerOptions {
  /** `CP_DOCKER_PG_ADMIN_URL`: makes, drops and backs up the shops' databases only. */
  adminUrl: string
  /** Tests: the shop's owner and runtime roles' operations (shop-roles.ts; Postgres otherwise). */
  shopRoles?: ShopRoles
  /** `CP_DOCKER_REDIS_ADMIN_URL`: makes, saves and removes each shop's user on the shared Redis. */
  redisAdminUrl: string
  /** Tests: the admin connection to the shared Redis (ioredis otherwise). */
  redisAdmin?: AdminRedisFactory
  /** `CP_DOCKER_S3_ADMIN_URL`: makes, switches and removes each shop's key and buckets on the object store. */
  s3AdminUrl: string
  /** Tests: the object store's HTTP exchange (fetch otherwise). */
  objectStoreHttp?: ObjectStoreHttp
  /** The shops' image, already on the host (`--pull never`). */
  image: string
  /** The shops' events Redis image, already on the host. */
  redisImage: string
  /** The shops' storefront image (`web`), already on the host (web.ts). */
  storefrontImage: string
  /** Tests: how a backend's `/health` and a storefront's answer are asked (web.ts `httpStatus`). */
  statusOf?: StatusOf
  /** Tests: how long a start waits for them (web.ts `BACKEND_WAIT_MS`, `WEB_WAIT_MS`). */
  waits?: { backendMs: number; webMs: number }
  /** The platform network: Postgres, the shared Redis, the control plane. */
  network: string
  /** The control plane's own folder for the shops' stores, logs and backups (absolute). */
  stateDir: string
  /** The shops' aliases' zone (`tenants.internal`, `CP_TENANT_API_HOSTS`). */
  zone: string
  /** The platform's domain: the shops' panels at `<code>.<domain>` (adr/0091 addendum §1). */
  publicDomain: string
  /** `STOREFRONT_DOMAIN`: the fallback storefronts' own domain; null while not chosen. */
  storefrontDomain: string | null
  controlPlaneUrl: string
  /** The platform's settings for every shop (shop-env.ts); null: none. */
  sharedEnvFile: string | null
  /** `STAFF_APP_ORIGINS` (adr/0094 Ek): given to every shop at each start; null or omitted: none. */
  staffAppOrigins?: string | null
  /** false: the internal Postgres speaks no TLS. */
  pgTls: boolean
  /** PgBouncer's `host:port`: the running shops connect through it, commands never. */
  pooler: string | null
  /**
   * A shop's processes (adr/0091 Ek 2026-11-30): `shared` for every shop
   * but those whose number is in `splitShops` (server + worker). A
   * per-shop choice from the shop's package is later work (TODO F16).
   */
  layout: ShopLayout
  splitShops: ReadonlySet<string>
  /** `CP_ESCROW_RECIPIENTS`: the age public keys backups are encrypted to (audit 3.2). */
  backupRecipients: readonly string[]
  /** `infra/backup/backup.sh` where the control plane runs. */
  backupScript: string
  roleLimits?: RoleLimits
  /** Every container's limits (limits.ts; `DEFAULT_LIMITS` when omitted). */
  limits?: ShopLimits
  /** The docker CLI, by absolute path (configured or found on PATH, provider.ts). */
  dockerBin: string
}

const SHOP_PORT = 9000
const QUICK_MS = 30_000

/**
 * The server's provisioner (F16.4, adr/0091 §2, adr/0061 §6.1): the
 * shop's database and role on the shared Postgres, its store, the closed
 * command list in one-off containers, and the shop itself as labelled,
 * hardened containers of the shops' image beside its own events Redis.
 * Design and hardening: docs/08 "DockerProvisioner".
 */
export class DockerProvisioner implements TenantProvisioner {
  readonly kind = "docker" as const
  // Each shop on its own alias (`apiBaseUrl`), the image's port: no port to give out
  readonly fixedPort = SHOP_PORT
  private readonly bin: string
  private readonly store: DockerStore
  private readonly rt: Runtime
  private readonly redisAcl: ShopRedisAcl
  private readonly objectStore: ShopObjectStore
  private readonly roles: ShopRoles
  private daemonChecked = false
  /** What each shop runs, by image, and its switch (images.ts; the upgrade's and rollback's). */
  readonly images: ImageControl
  /** Where a recorded image may be pulled from again: the configured images' registries. */
  private readonly registries: ReadonlySet<string>

  constructor(private readonly options: DockerProvisionerOptions) {
    const problems = [
      dockerAdminUrlProblem(options.adminUrl),
      dockerRedisAdminUrlProblem(options.redisAdminUrl),
      imageRefProblem(options.image),
      imageRefProblem(options.redisImage),
      imageRefProblem(options.storefrontImage),
      networkNameProblem(options.network),
      zoneProblem(options.zone),
      publicDomainProblem(options.publicDomain),
      options.storefrontDomain === null ? null : publicDomainProblem(options.storefrontDomain),
      isAbsolute(options.stateDir) ? null : "state folder",
      isAbsolute(options.backupScript) ? null : "backup script",
      options.sharedEnvFile === null || isAbsolute(options.sharedEnvFile) ? null : "shared env",
      options.pooler === null ? null : internalHostPortProblem(options.pooler),
    ]
    this.bin = options.dockerBin
    if (problems.some((problem) => problem !== null) || !isAbsolute(this.bin)) {
      throw new ProvisioningError("provisioning.docker_settings_invalid")
    }
    this.store = new DockerStore(
      options.stateDir,
      options.sharedEnvFile,
      platformShopEnv(options.staffAppOrigins ?? null)
    )
    this.redisAcl = new ShopRedisAcl(options.redisAdminUrl, options.redisAdmin)
    this.objectStore = new ShopObjectStore(options.s3AdminUrl, options.objectStoreHttp)
    this.roles = options.shopRoles ?? POSTGRES_SHOP_ROLES
    this.rt = {
      bin: this.bin,
      image: options.image,
      redisImage: options.redisImage,
      network: options.network,
      pgTls: options.pgTls,
      pooler: options.pooler,
      limits: options.limits ?? DEFAULT_LIMITS,
    }
    this.registries = new Set([options.image, options.storefrontImage].map(registryOf))
    this.images = dockerImageControl({
      bin: this.bin,
      configured: { backend: options.image, storefront: options.storefrontImage },
      running: (t) => {
        const shop = this.shop(t)
        return runningImages(this.rt, shop, this.layoutOf(shop))
      },
      switchTo: (t, images) => this.startOn({ ...t, images }),
    })
  }

  /**
   * Review M1: a daemon in debug mode logs each create request's body, the
   * container's environment (the shop's secrets) among it. Refused before
   * the first container with the shop's values; asked once.
   */
  private async assertDaemonQuiet(): Promise<void> {
    if (this.daemonChecked) {
      return
    }
    const answer = await dockerOk(this.bin, daemonDebugArgs(), "provisioning.docker_failed")
    if (answer.trim() !== "false") {
      throw new ProvisioningError("provisioning.docker_daemon_debug")
    }
    this.daemonChecked = true
  }

  private shop(t: ProvisionTarget): DockerShop {
    return dockerShopOf(t)
  }

  private layoutOf(shop: DockerShop): ShopLayout {
    return this.options.splitShops.has(shop.shop_no) ? "split" : this.options.layout
  }

  /**
   * The shop's logins on the shared services: its database and role, its
   * own user on the shared Redis (redis-acl.ts) and its own key and buckets
   * on the object store (object-store.ts), all from its store.
   */
  async ensureDatabase(t: ProvisionTarget): Promise<{ created: boolean }> {
    const shop = this.shop(t)
    const stored = await this.store.read(shop)
    const password = databasePasswordOf(stored)
    if (!password) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    const made = await database.ensureDatabase(
      this.options.adminUrl,
      shop.database,
      password,
      shop.tenant_id,
      this.roleLimits()
    )
    await this.ensureShopRoles(shop)
    await this.ensureRedisUser(shop, stored)
    await this.ensureObjectStore(shop, stored, true)
    return { created: made.database }
  }

  private roleLimits(): RoleLimits {
    return this.options.roleLimits ?? PRODUCTION_ROLE_LIMITS
  }

  /** Its owner role beside the runtime role (shop-roles.ts), before anything of it runs. */
  private async ensureShopRoles(shop: DockerShop): Promise<void> {
    await this.roles.ensure(this.options.adminUrl, shop.database, shop.tenant_id, this.roleLimits())
  }

  /**
   * Its database and role, then its Redis user and its keys on the shared
   * Redis, then its object-store identity and both buckets with their files.
   */
  async dropDatabase(t: ProvisionTarget): Promise<void> {
    const shop = this.shop(t)
    await database.dropDatabase(this.options.adminUrl, shop.database, shop.tenant_id)
    await this.roles.drop(this.options.adminUrl, shop.database, shop.tenant_id)
    // Under the shop's lock: a start or command running now cannot write the user back
    // Both revoked even when one fails; the first failure is thrown after
    await withShopLock(shop.shop_no, () =>
      allThenThrow([() => this.redisAcl.removeUser(shop), () => this.objectStore.remove(shop)])
    )
  }

  /**
   * The shop's Redis user as its rules say, applied again before anything
   * of it runs (setup, start, command): a restored or stale ACL file converges.
   */
  private async ensureRedisUser(shop: DockerShop, env: Record<string, string>): Promise<void> {
    const password = redisPasswordOf(env["REDIS_URL"], shop)
    if (!password) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    await this.redisAcl.ensureUser(shop, password)
  }

  /**
   * The shop's object-store identity, key, policy and buckets (object-store.ts);
   * `renew` at the setup writes the stored key again, a start or command only
   * adds what is missing.
   */
  private async ensureObjectStore(
    shop: DockerShop,
    env: Record<string, string>,
    renew: boolean
  ): Promise<void> {
    const secret = env["S3_SECRET_ACCESS_KEY"]
    if (!secret) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    await this.objectStore.ensure(shop, secret, renew)
  }

  async writeRuntimeSecrets(t: ProvisionTarget, secrets: RuntimeSecrets): Promise<void> {
    const shop = this.shop(t)
    const settings = {
      pg_host: new URL(this.options.adminUrl).host,
      pg_tls: this.options.pgTls,
      control_plane_url: this.options.controlPlaneUrl,
      public_domain: this.options.publicDomain,
      storefront_domain: this.options.storefrontDomain,
      redis_admin_url: this.options.redisAdminUrl,
    }
    await withShopLock(shop.shop_no, () =>
      this.store.write(shop, composeDockerStore(t, shop, secrets.values, settings))
    )
  }

  /**
   * The store and its folder, with the shop's events Redis, network and
   * volume: only this shop's, and not while a backend or a command of it
   * exists. Every listed container counts (review L5a); only the events
   * Redis may be left, and goes with the store.
   */
  async removeRuntimeSecrets(t: ProvisionTarget): Promise<void> {
    const shop = this.shop(t)
    await withShopLock(shop.shop_no, async () => {
      const ids = await dockerOk(
        this.bin,
        idsByLabelsArgs({ [LABELS.managed]: MANAGED_BY, [LABELS.tenant]: shop.tenant_id }),
        "provisioning.docker_failed",
        QUICK_MS
      )
      const owned = await ownedContainers(this.rt, shop)
      const redisOnly = owned.every((each) => each.role === "redis")
      if (countedLines(ids) !== owned.length || !redisOnly) {
        throw new ProvisioningError("provisioning.shop_running")
      }
      await stopShop(this.rt, shop)
      await removeShopResources(this.rt, shop)
      if (await this.store.removable(shop)) {
        await this.store.remove(shop)
      }
    })
  }

  /** A command of the closed list in a one-off container (command-run.ts). */
  async runTenantCommand(t: ProvisionTarget, cmd: TenantCommand): Promise<CommandResult> {
    const shop = this.shop(t)
    const medusa = argvOf(cmd)
    return await withShopLock(shop.shop_no, async () => {
      const env = await this.store.env(shop)
      await this.assertDaemonQuiet()
      await this.ensureRedisUser(shop, env)
      await this.ensureObjectStore(shop, env, false)
      await ensureEventsRedis(this.rt, shop)
      // The recorded image checked before anything of the shop is touched
      const image = t.images
        ? (await heldImage(this.bin, t.images.backend, this.registries)).id
        : this.options.image
      await this.ensureShopRoles(shop)
      // The owner's login lives for this command only (shop-roles.ts); an upgrade's migration
      // with the new image goes this way too (`t.images` the new ones)
      return await this.roles.withOwner(
        this.options.adminUrl,
        shop.database,
        shop.tenant_id,
        (owner) =>
          runShopCommand({
            bin: this.bin,
            image,
            network: this.options.network,
            events: { network: shop.network, redisUrl: eventsRedisUrl(shop) },
            shop,
            env,
            pgTls: this.options.pgTls,
            login: { owner },
            cmd,
            medusa,
            limits: this.rt.limits.command,
            cwd: this.options.stateDir,
            // The owner's invitation token is in that output, the profile's values may be in an
            // error's: kept nowhere
            logFile:
              cmd.name === "invite-owner" ||
              cmd.name === "apply-profile" ||
              cmd.name === "storefront-key"
                ? null
                : join(this.store.paths(shop).logDir, "commands.log"),
          })
      )
    })
  }

  /**
   * The shop's events Redis and its process(es), then its storefront
   * (web.ts) with the key `storefront-key` answers now: all together or
   * none (runtime.ts). The key is asked first, so a shop without one
   * starts nothing. On its recorded images (`t.images`, by id) when it has
   * them, else on the configured ones.
   */
  async start(t: ProvisionTarget): Promise<void> {
    await this.startOn(t)
  }

  /**
   * `start`, timed: what was running is stopped only once the key is
   * answered on the images it starts (images.ts `switchTo`'s `down_ms`).
   */
  private async startOn(t: ProvisionTarget): Promise<{ down_ms: number }> {
    const shop = this.shop(t)
    return await withShopLock(shop.shop_no, async () => {
      const images = await this.imageIds(t.images)
      const rt = { ...this.rt, image: images.backend }
      const env = await this.store.env(shop)
      await this.assertDaemonQuiet()
      await this.ensureRedisUser(shop, env)
      await this.ensureObjectStore(shop, env, false)
      await this.ensureShopRoles(shop)
      // On the images it starts (the runtime role, through PgBouncer: web.ts)
      const key = await askStorefrontKey(rt, shop, env, this.options.stateDir)
      const layout = this.layoutOf(shop)
      const down = Date.now()
      const zone = this.options.zone
      await startShop(rt, shop, layout, env, [aliasOf(shop, zone), codeAliasOf(shop, zone)])
      await startWeb(rt, shop, layout, env, {
        image: images.storefront,
        backendBase: this.apiBaseUrl(t),
        aliases: [webAliasOf(shop, zone), codeWebAliasOf(shop, zone)],
        settings: {
          publicDomain: this.options.publicDomain,
          storefrontDomain: this.options.storefrontDomain,
          key,
        },
        statusOf: this.options.statusOf ?? httpStatus,
        backendWaitMs: this.options.waits?.backendMs ?? BACKEND_WAIT_MS,
        webWaitMs: this.options.waits?.webMs ?? WEB_WAIT_MS,
      })
      return { down_ms: Date.now() - down }
    })
  }

  /** The recorded images' ids (checked here), or the configured references. */
  private async imageIds(images: ShopImages | undefined) {
    if (!images) {
      return { backend: this.options.image, storefront: this.options.storefrontImage }
    }
    const backend = await heldImage(this.bin, images.backend, this.registries)
    const storefront = await heldImage(this.bin, images.storefront, this.registries)
    return { backend: backend.id, storefront: storefront.id }
  }

  /**
   * Every container of the shop, stopped and removed together; then its
   * user on the shared Redis switched off and its connections closed, and
   * its object-store identity switched off, so a stopped (or suspended)
   * shop's password and key open nothing. The next start or command
   * switches them on again.
   */
  async stop(t: ProvisionTarget): Promise<void> {
    const shop = this.shop(t)
    // Every revocation runs even when a step before it fails; the first failure is thrown after
    await withShopLock(shop.shop_no, () =>
      allThenThrow([
        () => stopShop(this.rt, shop),
        () => this.redisAcl.disableUser(shop),
        () => this.objectStore.disable(shop),
      ])
    )
  }

  /** Its store, its containers (all of its layout running) and the server's `/health`. */
  async probe(t: ProvisionTarget): Promise<HealthResult> {
    const shop = this.shop(t)
    const secrets = await this.store.exists(shop)
    const running = allRunning(await ownedContainers(this.rt, shop), this.layoutOf(shop))
    const health = running ? await healthAt(this.apiBaseUrl(t)) : { status: null, latency_ms: null }
    return { secrets, running, healthy: health.status === 200, ...health }
  }

  /**
   * Audit 3.2: `infra/backup/backup.sh` against the shared Postgres
   * directly (the administrative login in a 0600 `.pgpass`), encrypted to
   * the escrow's keys, into `<state>/backups/<no>/`. The shop's files are
   * in the object store, not here: their backup is the store's.
   */
  async backup(t: ProvisionTarget): Promise<BackupSummary> {
    const shop = this.shop(t)
    await this.store.read(shop)
    const paths = this.store.paths(shop)
    return await runBackup({
      script: this.options.backupScript,
      database: shop.database,
      outDir: paths.backupDir,
      tenantId: shop.tenant_id,
      recipientsFile: paths.backupRecipients,
      recipients: this.options.backupRecipients,
      filesDir: null,
      adminUrl: this.options.adminUrl,
      pgExec: null,
      logFile: join(paths.logDir, "backup.log"),
    })
  }

  /** F16.11: the shop's backups' folder, under the backups' lock. */
  async removeBackups(t: ProvisionTarget): Promise<void> {
    const shop = this.shop(t)
    const paths = this.store.paths(shop)
    await removeBackupDir(paths.backupDir, paths.backupRecipients, {
      tenantId: shop.tenant_id,
      database: shop.database,
    })
  }

  /** The image's release (its OCI labels, as release.json in it); null when it has no commit. */
  async availableRelease(t: ProvisionTarget): Promise<BuiltRelease | null> {
    this.shop(t)
    const answer = await docker(this.bin, imageLabelsArgs(this.options.image), QUICK_MS)
    return answer.code === 0 ? releaseOfLabels(answer.stdout) : null
  }

  /**
   * A shop's port is its record's number only: its backend listens on 9000
   * inside its own container and publishes nothing on the host.
   */
  portUsable(port: number): Promise<boolean> {
    return Promise.resolve(Number.isInteger(port) && port > 0 && port <= 65_535)
  }

  /** Its alias on the platform network (`s<no>.<zone>:9000`), never anything the shop said. */
  apiBaseUrl(t: ProvisionTarget): string {
    return `http://${aliasOf(this.shop(t), this.options.zone)}:${String(SHOP_PORT)}`
  }
}

/** Each step in turn, whatever the ones before did; then the first failure, if any. */
async function allThenThrow(steps: (() => Promise<unknown>)[]): Promise<void> {
  const failures: Error[] = []
  for (const step of steps) {
    try {
      await step()
    } catch (error) {
      failures.push(
        error instanceof Error ? error : new ProvisioningError("provisioning.docker_failed")
      )
    }
  }
  if (failures[0]) {
    throw failures[0]
  }
}

export { releaseOfLabels }

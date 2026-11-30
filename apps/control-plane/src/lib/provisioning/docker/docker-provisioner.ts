import { lstat, mkdir, rm } from "node:fs/promises"
import { dirname, isAbsolute, join } from "node:path"
import type { RuntimeSecrets } from "../../vault/tenant-secrets"
import { dockerAdminUrlProblem } from "../docker-env"
import { ProvisioningError } from "../provisioner"
import type {
  BackupSummary,
  BuiltRelease,
  CommandResult,
  HealthResult,
  ProvisionTarget,
  TenantCommand,
  TenantProvisioner,
} from "../provisioner"
import { PRODUCTION_ROLE_LIMITS } from "../role-limits"
import type { RoleLimits } from "../role-limits"
import { argvOf } from "../local/commands"
import * as database from "../local/database"
import { databasePasswordOf, ownEnvFile, readEnvFile, writeEnvFile } from "../local/env-file"
import { countedLines, daemonDebugArgs, idsByLabelsArgs, imageLabelsArgs } from "./args"
import type { ContainerLimits } from "./args"
import { releaseOfLabels, runShopCommand } from "./command-run"
import { docker, dockerOk } from "./docker-cli"
import {
  LABELS,
  MANAGED_BY,
  aliasOf,
  dockerShopOf,
  imageRefProblem,
  networkNameProblem,
  zoneProblem,
} from "./names"
import type { DockerShop } from "./names"
import { withShopLock } from "./shop-lock"
import { composeDockerStore, mergeShopEnv, publicDomainProblem } from "./shop-env"

export interface DockerProvisionerOptions {
  /** `CP_DOCKER_PG_ADMIN_URL`: makes and drops the shops' databases and roles only. */
  adminUrl: string
  /** The shops' image, already on the host (`--pull never`). */
  image: string
  /** The platform network: Postgres, the shared Redis, the control plane. */
  network: string
  /** The control plane's own folder for the shops' stores and logs (absolute, 0700). */
  stateDir: string
  /** The shops' aliases' zone (`tenants.internal`, `CP_TENANT_API_HOSTS`). */
  zone: string
  /** The platform's domain (adr/0091 §3). */
  publicDomain: string
  controlPlaneUrl: string
  /** The platform's settings for every shop (shop-env.ts); null: none. */
  sharedEnvFile: string | null
  /** false: the internal Postgres speaks no TLS. */
  pgTls: boolean
  roleLimits?: RoleLimits
  commandLimits?: ContainerLimits
  /** The docker CLI, by absolute path (`/usr/bin/docker`). */
  dockerBin?: string
}

const SHOP_PORT = 9000
const QUICK_MS = 30_000

/**
 * The server's provisioner (F16.4, adr/0091 §2, adr/0061 §6.1), part 1:
 * the shop's database and role on the shared Postgres, its store, and the
 * closed command list in one-off containers of the shops' image. Running
 * the shop (start, stop, probe) and its backups are part 2.
 */
export class DockerProvisioner implements TenantProvisioner {
  readonly kind = "docker" as const
  private readonly bin: string

  constructor(private readonly options: DockerProvisionerOptions) {
    const problems = [
      dockerAdminUrlProblem(options.adminUrl),
      imageRefProblem(options.image),
      networkNameProblem(options.network),
      zoneProblem(options.zone),
      publicDomainProblem(options.publicDomain),
      isAbsolute(options.stateDir) ? null : "state folder",
      options.sharedEnvFile === null || isAbsolute(options.sharedEnvFile) ? null : "shared env",
    ]
    if (problems.some((problem) => problem !== null)) {
      throw new ProvisioningError("provisioning.docker_settings_invalid")
    }
    this.bin = options.dockerBin ?? "/usr/bin/docker"
    if (!isAbsolute(this.bin)) {
      throw new ProvisioningError("provisioning.docker_settings_invalid")
    }
  }

  private daemonChecked = false

  /**
   * Review M1: a daemon in debug mode logs each create request's body, the
   * container's environment (the shop's secrets) among it. Refused before
   * the first container with the shop's values; asked once.
   */
  private async assertDaemonQuiet(): Promise<void> {
    if (this.daemonChecked) {
      return
    }
    const answer = await dockerOk(
      this.bin,
      daemonDebugArgs(),
      "provisioning.docker_failed",
      QUICK_MS
    )
    if (answer.trim() !== "false") {
      throw new ProvisioningError("provisioning.docker_daemon_debug")
    }
    this.daemonChecked = true
  }

  private shop(t: ProvisionTarget): DockerShop {
    return dockerShopOf(t)
  }

  /** `<state>/shops/<no>/`: the store `.env` (0600) and `logs/`, in 0700 folders. */
  private paths(shop: DockerShop) {
    const dir = join(this.options.stateDir, "shops", shop.shop_no)
    return { dir, envFile: join(dir, ".env"), logDir: join(dir, "logs") }
  }

  private async store(shop: DockerShop): Promise<Record<string, string>> {
    const env = await ownEnvFile(this.paths(shop).envFile, shop.tenant_id)
    if (!env) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    return env
  }

  /** The shop's store with the platform's shared settings (read afresh each time). */
  private async shopEnv(shop: DockerShop): Promise<Record<string, string>> {
    const shared = this.options.sharedEnvFile ? await readEnvFile(this.options.sharedEnvFile) : {}
    if (shared === null) {
      throw new ProvisioningError("provisioning.docker_shared_env_missing")
    }
    return mergeShopEnv(await this.store(shop), shared)
  }

  /**
   * How many containers this provisioner made for the shop exist, in any
   * state (by its labels, never a name alone). Every line counts (review
   * L5a): what this code cannot read is still a container.
   */
  private async ownedCount(shop: DockerShop): Promise<number> {
    const out = await dockerOk(
      this.bin,
      idsByLabelsArgs({ [LABELS.managed]: MANAGED_BY, [LABELS.tenant]: shop.tenant_id }),
      "provisioning.docker_failed",
      QUICK_MS
    )
    return countedLines(out)
  }

  async ensureDatabase(t: ProvisionTarget): Promise<{ created: boolean }> {
    const shop = this.shop(t)
    const password = databasePasswordOf(await this.store(shop))
    if (!password) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    const made = await database.ensureDatabase(
      this.options.adminUrl,
      shop.database,
      password,
      shop.tenant_id,
      this.options.roleLimits ?? PRODUCTION_ROLE_LIMITS
    )
    return { created: made.database }
  }

  async dropDatabase(t: ProvisionTarget): Promise<void> {
    const shop = this.shop(t)
    await database.dropDatabase(this.options.adminUrl, shop.database, shop.tenant_id)
  }

  /** A new store only: a folder already there (any shop's, or none's) is not written into. */
  async writeRuntimeSecrets(t: ProvisionTarget, secrets: RuntimeSecrets): Promise<void> {
    const shop = this.shop(t)
    await withShopLock(shop.shop_no, () => this.writeStore(t, shop, secrets))
  }

  private async writeStore(t: ProvisionTarget, shop: DockerShop, secrets: RuntimeSecrets) {
    const paths = this.paths(shop)
    await mkdir(dirname(paths.dir), { recursive: true, mode: 0o700 })
    try {
      // Review L6: the shop's folder made by this call alone (never recursive here)
      await mkdir(paths.dir, { mode: 0o700 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new ProvisioningError("provisioning.foreign_shop")
      }
      throw error
    }
    const settings = {
      pg_host: new URL(this.options.adminUrl).host,
      pg_tls: this.options.pgTls,
      control_plane_url: this.options.controlPlaneUrl,
      public_domain: this.options.publicDomain,
    }
    await writeEnvFile(paths.envFile, composeDockerStore(t, shop, secrets.values, settings))
  }

  /** The store and its folder: only this shop's, and not while a container of it exists. */
  async removeRuntimeSecrets(t: ProvisionTarget): Promise<void> {
    const shop = this.shop(t)
    await withShopLock(shop.shop_no, async () => {
      const paths = this.paths(shop)
      if (!(await lstat(paths.dir).catch(() => null))) {
        return
      }
      if (!(await ownEnvFile(paths.envFile, shop.tenant_id))) {
        throw new ProvisioningError("provisioning.foreign_shop")
      }
      if ((await this.ownedCount(shop)) > 0) {
        throw new ProvisioningError("provisioning.shop_running")
      }
      await rm(paths.dir, { recursive: true, force: true })
    })
  }

  /**
   * A command of the closed list in a one-off container of the shops'
   * image: the direct database URL with the role's timeouts off for its
   * session (database-urls.ts), its document on stdin, a time limit after
   * which the container is removed whatever it does. The result line is
   * read as the local provisioner reads it.
   */
  async runTenantCommand(t: ProvisionTarget, cmd: TenantCommand): Promise<CommandResult> {
    const shop = this.shop(t)
    const medusa = argvOf(cmd)
    return await withShopLock(shop.shop_no, () => this.runCommandOf(shop, cmd, medusa))
  }

  private async runCommandOf(
    shop: DockerShop,
    cmd: TenantCommand,
    medusa: string[]
  ): Promise<CommandResult> {
    const env = await this.shopEnv(shop)
    await this.assertDaemonQuiet()
    return await runShopCommand({
      bin: this.bin,
      image: this.options.image,
      network: this.options.network,
      shop,
      env,
      pgTls: this.options.pgTls,
      cmd,
      medusa,
      ...(this.options.commandLimits ? { limits: this.options.commandLimits } : {}),
      cwd: this.options.stateDir,
      // The owner's invitation token is in that output, the profile's values may be in an
      // error's: kept nowhere
      logFile:
        cmd.name === "invite-owner" || cmd.name === "apply-profile"
          ? null
          : join(this.paths(shop).logDir, "commands.log"),
    })
  }

  /** Part 2. */
  async start(t: ProvisionTarget): Promise<void> {
    await this.notYet(t)
  }

  /** Part 2. */
  async stop(t: ProvisionTarget): Promise<void> {
    await this.notYet(t)
  }

  /** Part 2. */
  async probe(t: ProvisionTarget): Promise<HealthResult> {
    return await this.notYet(t)
  }

  /** Part 2. */
  async backup(t: ProvisionTarget): Promise<BackupSummary> {
    return await this.notYet(t)
  }

  /** Part 2. */
  async removeBackups(t: ProvisionTarget): Promise<void> {
    await this.notYet(t)
  }

  private notYet(t: ProvisionTarget): Promise<never> {
    this.shop(t)
    return Promise.reject(new ProvisioningError("provisioning.docker_not_implemented"))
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

export { releaseOfLabels }

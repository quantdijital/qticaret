import { randomBytes } from "node:crypto"
import { lstat, rm } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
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
import { DIRECT_SESSION_OPTIONS, PRODUCTION_ROLE_LIMITS } from "../role-limits"
import type { RoleLimits } from "../role-limits"
import { COMMAND_TIMEOUT_MS, argvOf, runCommand } from "../local/commands"
import * as database from "../local/database"
import { databasePasswordOf, ownEnvFile, readEnvFile, writeEnvFile } from "../local/env-file"
import {
  COMMAND_LIMITS,
  commandRunArgs,
  forceRemoveArgs,
  imageLabelsArgs,
  listByLabelsArgs,
  listedContainers,
} from "./args"
import type { ContainerLimits } from "./args"
import { cliRunEnv, docker, dockerOk } from "./docker-cli"
import {
  LABELS,
  MANAGED_BY,
  aliasOf,
  commandContainerName,
  dockerShopOf,
  imageRefProblem,
  labelsOf,
  networkNameProblem,
  zoneProblem,
} from "./names"
import type { DockerShop } from "./names"
import {
  composeDockerStore,
  dockerDatabaseUrl,
  mergeShopEnv,
  publicDomainProblem,
} from "./shop-env"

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
  /** The docker CLI (`docker` on PATH). */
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
    this.bin = options.dockerBin ?? "docker"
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

  /** The containers this provisioner made for the shop (by its labels, never a name alone). */
  private async owned(shop: DockerShop) {
    const out = await dockerOk(
      this.bin,
      listByLabelsArgs({ [LABELS.managed]: MANAGED_BY, [LABELS.tenant]: shop.tenant_id }),
      "provisioning.docker_failed",
      QUICK_MS
    )
    return listedContainers(out)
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
    const paths = this.paths(shop)
    if (await lstat(paths.dir).catch(() => null)) {
      throw new ProvisioningError("provisioning.foreign_shop")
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
    const paths = this.paths(shop)
    if (!(await lstat(paths.dir).catch(() => null))) {
      return
    }
    if (!(await ownEnvFile(paths.envFile, shop.tenant_id))) {
      throw new ProvisioningError("provisioning.foreign_shop")
    }
    if ((await this.owned(shop)).length > 0) {
      throw new ProvisioningError("provisioning.shop_running")
    }
    await rm(paths.dir, { recursive: true, force: true })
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
    const env = await this.shopEnv(shop)
    const stored = env["DATABASE_URL"]
    if (!stored) {
      throw new ProvisioningError("provisioning.secrets_missing")
    }
    const direct = {
      ...env,
      DATABASE_URL: dockerDatabaseUrl(stored, null, this.options.pgTls),
      PGOPTIONS: DIRECT_SESSION_OPTIONS,
    }
    const cli = cliRunEnv(direct)
    const name = commandContainerName(shop, randomBytes(6).toString("hex"))
    const stdin = cmd.name === "plan-import" || cmd.name === "apply-profile"
    const args = commandRunArgs({
      name,
      image: this.options.image,
      network: this.options.network,
      labels: labelsOf(shop, "command"),
      envNames: cli.names,
      stdin,
      medusa,
      limits: this.options.commandLimits ?? COMMAND_LIMITS,
    })
    try {
      return await runCommand({
        cli: "",
        program: this.bin,
        cwd: this.options.stateDir,
        env: cli.env,
        args,
        ...(stdin ? { stdin: cmd.document } : {}),
        timeoutMs: COMMAND_TIMEOUT_MS[cmd.name],
        // The owner's invitation token is in that output, the profile's values may be in an
        // error's: kept nowhere
        logFile:
          cmd.name === "invite-owner" || cmd.name === "apply-profile"
            ? null
            : join(this.paths(shop).logDir, "commands.log"),
      })
    } finally {
      // Gone already after a normal exit (`--rm`); past the time limit, or when the CLI was
      // killed, the container may still run: removed, so no command outlives its step
      await docker(this.bin, forceRemoveArgs(name), QUICK_MS)
    }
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

const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/
const COMMIT = /^[0-9a-f]{7,40}$/

/** `docker image inspect`'s labels read for the release; null unless both are well formed. */
export function releaseOfLabels(stdout: string): BuiltRelease | null {
  try {
    const labels = JSON.parse(stdout) as Record<string, unknown> | null
    const version = labels?.["org.opencontainers.image.version"]
    const commit = labels?.["org.opencontainers.image.revision"]
    return typeof version === "string" &&
      SEMVER.test(version) &&
      typeof commit === "string" &&
      COMMIT.test(commit)
      ? { version, commit }
      : null
  } catch {
    return null
  }
}

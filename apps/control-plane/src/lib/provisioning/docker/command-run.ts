import { randomBytes } from "node:crypto"
import { ProvisioningError } from "../provisioner"
import type { BuiltRelease, CommandResult, TenantCommand } from "../provisioner"
import { DIRECT_SESSION_OPTIONS } from "../role-limits"
import { COMMAND_TIMEOUT_MS, runCommand, stdinOf } from "../local/commands"
import { commandRunArgs, countedLines, forceRemoveArgs, idsByNameArgs } from "./args"
import { cliRunEnv, docker } from "./docker-cli"
import { nodeOptions } from "./limits"
import type { ProcessLimits } from "./limits"
import { commandContainerName, labelsOf } from "./names"
import type { DockerShop } from "./names"
import { dockerDatabaseUrl } from "./shop-env"

const QUICK_MS = 30_000

export interface ShopCommand {
  bin: string
  image: string
  network: string
  /**
   * The shop's network and its events Redis there (part 2): a setup's
   * scripts emit events its worker takes later.
   */
  events?: { network: string; redisUrl: string }
  shop: DockerShop
  /** The shop's env (store and shared settings, shop-env.ts `mergeShopEnv`). */
  env: Record<string, string>
  pgTls: boolean
  /**
   * Who the command signs in as (shop-roles.ts): the owner role with the
   * password `openOwner` gave it, directly and without timeouts (`owner`);
   * else the runtime role of the store, through `pooler` when one is named.
   */
  login: { owner: { user: string; password: string } } | { pooler: string | null }
  cmd: TenantCommand
  /** Medusa CLI's arguments (local/commands.ts `argvOf`). */
  medusa: readonly string[]
  limits: ProcessLimits
  cwd: string
  /** The shop's command log; null keeps the output nowhere. */
  logFile: string | null
}

/**
 * A command of the closed list in a one-off container of the shops'
 * image: as the owner, the direct database URL with the timeouts off for
 * its session (database-urls.ts); as the runtime role, the running shop's
 * URL and nothing to lift them (PgBouncer refuses `options`); its document on stdin, a time limit inside
 * the container and outside it, after which the container is removed
 * whatever it does. The result line is read as the local provisioner reads it.
 */
export async function runShopCommand(run: ShopCommand): Promise<CommandResult> {
  const stored = run.env["DATABASE_URL"]
  if (!stored) {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  const database =
    "owner" in run.login
      ? {
          DATABASE_URL: ownerDatabaseUrl(stored, run.login.owner, run.pgTls),
          PGOPTIONS: DIRECT_SESSION_OPTIONS,
        }
      : { DATABASE_URL: dockerDatabaseUrl(stored, run.login.pooler, run.pgTls) }
  const cli = cliRunEnv({
    ...run.env,
    ...database,
    NODE_OPTIONS: nodeOptions(run.limits),
    ...(run.events ? { EVENTS_REDIS_URL: run.events.redisUrl } : {}),
  })
  const name = commandContainerName(run.shop, randomBytes(6).toString("hex"))
  const document = stdinOf(run.cmd)
  const timeoutMs = COMMAND_TIMEOUT_MS[run.cmd.name]
  const args = commandRunArgs({
    name,
    image: run.image,
    network: run.network,
    ...(run.events ? { shopNetwork: run.events.network } : {}),
    labels: labelsOf(run.shop, "command"),
    envNames: cli.names,
    stdin: document !== null,
    medusa: run.medusa,
    limits: run.limits,
    // Inside, a little before the run's own limit: the container ends first
    timeoutSeconds: Math.floor(timeoutMs / 1000) - 15,
  })
  try {
    return await runCommand({
      cli: "",
      program: run.bin,
      cwd: run.cwd,
      env: cli.env,
      args,
      ...(document === null ? {} : { stdin: document }),
      timeoutMs,
      logFile: run.logFile,
    })
  } finally {
    // Gone already after a normal exit (`--rm`); past the time limit, or when the CLI was
    // killed, it may still run: removed, so no command outlives its step (review L7)
    await removeContainer(run.bin, name)
  }
}

/** The stored (direct) URL with the owner's login in place of the runtime role's. */
export function ownerDatabaseUrl(
  stored: string,
  owner: { user: string; password: string },
  tls: boolean
): string {
  const url = new URL(dockerDatabaseUrl(stored, null, tls))
  url.username = owner.user
  url.password = encodeURIComponent(owner.password)
  return url.toString()
}

/** Removed, or confirmed gone; tried three times, else the step fails loudly. */
export async function removeContainer(bin: string, name: string): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const answer = await docker(bin, forceRemoveArgs(name), QUICK_MS)
    if (answer.code === 0) {
      return
    }
    const left = await docker(bin, idsByNameArgs(name), QUICK_MS)
    if (left.code === 0 && countedLines(left.stdout) === 0) {
      return
    }
  }
  throw new ProvisioningError("provisioning.docker_failed")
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

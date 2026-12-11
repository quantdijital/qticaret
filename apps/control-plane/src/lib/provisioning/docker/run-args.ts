import { ProvisioningError } from "../provisioner"
import { IMAGE_HOME_TMPFS, IMAGE_USER, envNameArgs, hardeningArgs, labelArgs } from "./args"
import type { ContainerLimits } from "./args"
import type { RedisLimits } from "./limits"

/**
 * The argument lists that run a shop (F16.4 part 2, adr/0091 §2 and its
 * 2026-11-30 addendum): its own network, its small Redis for the event bus
 * and workflow engine, and its backend as one `shared` process or a
 * `server` + `worker` pair. Same rules as args.ts: argv only, checked
 * values, names for the environment, every container hardened.
 */

/** A shop's processes, by layout (adr/0091 Ek 2026-11-30: small shops one process). */
export type ShopLayout = "shared" | "split"
export type BackendRole = "shared" | "server" | "worker"

export const rolesOf = (layout: ShopLayout): BackendRole[] =>
  layout === "split" ? ["server", "worker"] : ["shared"]

/** The redis image's own user (`redis`, uid 999 in the official image). */
export const REDIS_USER = "999:999"

const DOCKER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/
const ALIAS = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/

const invalid = (): never => {
  throw new ProvisioningError("provisioning.docker_argument_invalid")
}

function checkName(...names: string[]): void {
  if (names.some((name) => !DOCKER_NAME.test(name))) {
    invalid()
  }
}

/**
 * The shop's own network: internal (no route out), so only that shop's
 * containers reach its Redis. Its backend is on the platform network too.
 */
export function networkCreateArgs(name: string, labels: Record<string, string>): string[] {
  checkName(name)
  return ["network", "create", "--internal", "--driver", "bridge", ...labelArgs(labels), name]
}

export function networkInspectLabelsArgs(name: string): string[] {
  checkName(name)
  return ["network", "inspect", "--format", "{{json .Labels}}", name]
}

export function volumeInspectLabelsArgs(name: string): string[] {
  checkName(name)
  return ["volume", "inspect", "--format", "{{json .Labels}}", name]
}

export function volumeCreateArgs(name: string, labels: Record<string, string>): string[] {
  checkName(name)
  return ["volume", "create", ...labelArgs(labels), name]
}

export interface RedisRun {
  limits: RedisLimits
  name: string
  image: string
  network: string
  volume: string
  labels: Record<string, string>
}

/**
 * The shop's events Redis. Its state is kept (append-only file on a named
 * volume, fsync every second): the workflow engine's checkpoints of
 * long-running workflows and the queued events and scheduled jobs live
 * there, and losing them at a host restart would drop an order's mails or
 * a half-done workflow. `noeviction`: at its limit a write fails loudly
 * rather than silently dropping a checkpoint. No password: only the
 * shop's containers are on its network. No snapshot (`save ""`): the AOF
 * is the state.
 */
export function redisRunArgs(run: RedisRun): string[] {
  checkName(run.name, run.network, run.volume)
  return [
    "run",
    "--detach",
    "--name",
    run.name,
    "--pull",
    "never",
    "--restart",
    "unless-stopped",
    "--network",
    run.network,
    "--log-driver",
    "json-file",
    "--log-opt",
    "max-size=5m",
    "--log-opt",
    "max-file=2",
    "--mount",
    `type=volume,source=${run.volume},target=/data`,
    ...hardeningArgs(run.limits, REDIS_USER),
    ...labelArgs(run.labels),
    run.image,
    "redis-server",
    "--maxmemory",
    `${String(run.limits.maxmemory_mb)}mb`,
    "--maxmemory-policy",
    "noeviction",
    "--appendonly",
    "yes",
    "--appendfsync",
    "everysec",
    "--save",
    "",
    "--protected-mode",
    "no",
  ]
}

export interface BackendRun {
  name: string
  image: string
  /** The platform network (Postgres, the shared Redis, the control plane). */
  network: string
  /**
   * Its addresses there (`s<no>.<zone>`, `<code>.k.<zone>`; the storefront's
   * `-web` and `.v.` ones): the server's and the shared process's only, none
   * for the worker.
   */
  aliases: readonly string[]
  /** The shop's own network (its events Redis). */
  shopNetwork: string
  /** The storefront's network (`webNetworkOf`): the process answering HTTP only. */
  webNetwork?: string
  labels: Record<string, string>
  envNames: readonly string[]
  limits: ContainerLimits
}

/**
 * The HTTP process's name on the storefront's network alone (`<container>-api`).
 * Its container name resolves on every network the two share, the platform's
 * included, and Docker 29 may answer with that address, where the firewall keeps
 * shops from each other (infra/docker/firewall): an alias given on one network
 * resolves there only.
 */
export const webBackendAlias = (name: string): string => `${name}-api`

/**
 * A backend process on both networks (Docker 25+'s `--network
 * name=…,alias=…`), restarted by Docker unless stopped, its log bounded,
 * 30 s for Medusa's graceful shutdown. The image's own command (`medusa start`).
 */
export function backendRunArgs(run: BackendRun): string[] {
  checkName(run.name, run.network, run.shopNetwork, ...(run.webNetwork ? [run.webNetwork] : []))
  if (run.aliases.some((alias) => !ALIAS.test(alias) || alias.length > 253)) {
    invalid()
  }
  return [
    "run",
    "--detach",
    "--name",
    run.name,
    "--pull",
    "never",
    "--restart",
    "unless-stopped",
    "--network",
    [`name=${run.network}`, ...run.aliases.map((alias) => `alias=${alias}`)].join(","),
    "--network",
    `name=${run.shopNetwork}`,
    ...(run.webNetwork
      ? ["--network", `name=${run.webNetwork},alias=${webBackendAlias(run.name)}`]
      : []),
    "--log-driver",
    "json-file",
    "--log-opt",
    "max-size=10m",
    "--log-opt",
    "max-file=3",
    "--stop-timeout",
    "30",
    ...hardeningArgs(run.limits, IMAGE_USER),
    "--tmpfs",
    IMAGE_HOME_TMPFS,
    ...labelArgs(run.labels),
    ...envNameArgs(run.envNames),
    run.image,
  ]
}

export function startArgs(name: string): string[] {
  checkName(name)
  return ["start", name]
}

/** Stopped with its grace (SIGTERM, Medusa's graceful shutdown). */
export function stopArgs(name: string): string[] {
  checkName(name)
  return ["stop", "--time", "30", name]
}

export function networkRemoveArgs(name: string): string[] {
  checkName(name)
  return ["network", "rm", name]
}

export function volumeRemoveArgs(name: string): string[] {
  checkName(name)
  return ["volume", "rm", name]
}

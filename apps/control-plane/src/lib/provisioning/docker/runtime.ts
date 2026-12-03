import { ProvisioningError } from "../provisioner"
import {
  countedLines,
  forceRemoveArgs,
  idsByLabelsArgs,
  listByLabelsArgs,
  listedContainers,
  nameListArgs,
} from "./args"
import { removeContainer } from "./command-run"
import type { Listed } from "./args"
import { cliRunEnv, docker, dockerOk } from "./docker-cli"
import { LABELS, MANAGED_BY, containerName, labelsOf, webNetworkOf } from "./names"
import type { DockerShop } from "./names"
import {
  backendRunArgs,
  networkCreateArgs,
  networkInspectLabelsArgs,
  networkRemoveArgs,
  redisRunArgs,
  rolesOf,
  startArgs,
  stopArgs,
  volumeCreateArgs,
  volumeInspectLabelsArgs,
  volumeRemoveArgs,
} from "./run-args"
import type { ShopLayout } from "./run-args"
import { nodeOptions } from "./limits"
import type { ShopLimits } from "./limits"
import { dockerDatabaseUrl } from "./shop-env"

/**
 * Running a shop (F16.4 part 2): its network, its events Redis and its
 * backend process(es), all labelled with its id. Started all together or
 * not at all; stopped all together. Every container acted on is one this
 * provisioner listed by the shop's labels, never one found by a name alone.
 */

const QUICK_MS = 30_000
const RUN_MS = 120_000
const STOP_MS = 60_000

export interface Runtime {
  bin: string
  image: string
  redisImage: string
  /** The platform network. */
  network: string
  pgTls: boolean
  /** PgBouncer's `host:port` on the platform network; the running shop connects through it. */
  pooler: string | null
  limits: ShopLimits
}

/** The shop's events Redis's name, and its URL on the shop's network. */
export const redisNameOf = (shop: DockerShop) => containerName(shop, "redis")
export const eventsRedisUrl = (shop: DockerShop) => `redis://${redisNameOf(shop)}:6379`
const volumeOf = (shop: DockerShop) => `${redisNameOf(shop)}-data`

/** The shop's containers this provisioner made, with their states and roles. */
export async function ownedContainers(rt: Runtime, shop: DockerShop): Promise<Listed[]> {
  const out = await dockerOk(
    rt.bin,
    listByLabelsArgs({ [LABELS.managed]: MANAGED_BY, [LABELS.tenant]: shop.tenant_id }),
    "provisioning.docker_failed",
    QUICK_MS
  )
  return listedContainers(out)
}

/**
 * A network or volume of the shop: absent, ours (its labels name the
 * shop), or another's (refused: never used or removed).
 */
async function ownership(
  rt: Runtime,
  kind: "network" | "volume",
  name: string,
  shop: DockerShop
): Promise<"absent" | "ours"> {
  // Absent only when the daemon says so (review L2): any other failure is an error,
  // never a reason to skip removing what may hold the shop's queued events
  const listed = await dockerOk(rt.bin, nameListArgs(kind, name), "provisioning.docker_failed")
  if (countedLines(listed) === 0) {
    return "absent"
  }
  const answer = await dockerOk(
    rt.bin,
    kind === "network" ? networkInspectLabelsArgs(name) : volumeInspectLabelsArgs(name),
    "provisioning.docker_failed",
    QUICK_MS
  )
  let labels: Record<string, string> | null
  try {
    labels = JSON.parse(answer) as Record<string, string> | null
  } catch {
    labels = null
  }
  if (labels?.[LABELS.managed] !== MANAGED_BY || labels[LABELS.tenant] !== shop.tenant_id) {
    throw new ProvisioningError("provisioning.foreign_shop")
  }
  return "ours"
}

/**
 * The shop's network and its events Redis, up (made, or started again).
 * Commands need it too: a setup's scripts emit events the worker takes.
 */
export async function ensureEventsRedis(rt: Runtime, shop: DockerShop): Promise<void> {
  const labels = labelsOf(shop, "redis")
  if ((await ownership(rt, "network", shop.network, shop)) === "absent") {
    await dockerOk(rt.bin, networkCreateArgs(shop.network, labels), "provisioning.docker_failed")
  }
  const volume = volumeOf(shop)
  if ((await ownership(rt, "volume", volume, shop)) === "absent") {
    await dockerOk(rt.bin, volumeCreateArgs(volume, labels), "provisioning.docker_failed")
  }
  const name = redisNameOf(shop)
  const found = (await ownedContainers(rt, shop)).find(
    (each) => each.role === "redis" && each.name === name
  )
  if (found?.state === "running") {
    return
  }
  if (found) {
    await dockerOk(rt.bin, startArgs(name), "provisioning.docker_failed", RUN_MS)
    return
  }
  await dockerOk(
    rt.bin,
    redisRunArgs({
      name,
      image: rt.redisImage,
      network: shop.network,
      volume,
      labels,
      limits: rt.limits.redis,
    }),
    "provisioning.docker_failed",
    RUN_MS
  )
}

/** The storefront's own internal network (names.ts `webNetworkOf`), made when absent. */
export async function ensureWebNetwork(rt: Runtime, shop: DockerShop): Promise<void> {
  const name = webNetworkOf(shop)
  if ((await ownership(rt, "network", name, shop)) === "absent") {
    await dockerOk(
      rt.bin,
      networkCreateArgs(name, labelsOf(shop, "web")),
      "provisioning.docker_failed"
    )
  }
}

/** What the backend's processes get on top of the shop's env. */
export function backendEnv(
  rt: Runtime,
  shop: DockerShop,
  env: Record<string, string>,
  role: "shared" | "server" | "worker"
): Record<string, string> {
  const stored = env["DATABASE_URL"]
  if (!stored) {
    throw new ProvisioningError("provisioning.secrets_missing")
  }
  return {
    ...env,
    DATABASE_URL: dockerDatabaseUrl(stored, rt.pooler, rt.pgTls),
    EVENTS_REDIS_URL: eventsRedisUrl(shop),
    MEDUSA_WORKER_MODE: role,
    // The image's condition kept (docs/08), the heap under the container's limit
    NODE_OPTIONS: nodeOptions(rt.limits[role]),
  }
}

/**
 * The shop up: its events Redis, then each backend process of its layout.
 * Leftovers of an earlier start (exited, half made) are removed first. Any
 * failure removes everything this start made: all or nothing.
 */
export async function startShop(
  rt: Runtime,
  shop: DockerShop,
  layout: ShopLayout,
  env: Record<string, string>,
  /** The HTTP process's names on the platform network (`s<no>.<zone>`, `<code>.k.<zone>`). */
  aliases: readonly string[]
): Promise<void> {
  try {
    // Leftovers of an earlier start: stopped with their grace first (review L1)
    await stopContainers(rt, shop, (each) => each.role !== "redis")
    await removeContainers(rt, shop, (each) => each.role !== "redis")
    await ensureEventsRedis(rt, shop)
    await ensureWebNetwork(rt, shop)
    for (const role of rolesOf(layout)) {
      const cli = cliRunEnv(backendEnv(rt, shop, env, role))
      const args = backendRunArgs({
        name: containerName(shop, role),
        image: rt.image,
        network: rt.network,
        // The worker answers no HTTP: no address
        aliases: role === "worker" ? [] : aliases,
        shopNetwork: shop.network,
        // The storefront reaches the process answering HTTP there, never the worker
        ...(role === "worker" ? {} : { webNetwork: webNetworkOf(shop) }),
        labels: labelsOf(shop, role),
        envNames: cli.names,
        limits: rt.limits[role],
      })
      const answer = await docker(rt.bin, args, RUN_MS, cli.env)
      if (answer.code !== 0) {
        throw new ProvisioningError("provisioning.start_failed")
      }
    }
  } catch (error) {
    await rollBack(rt, shop)
    throw error instanceof ProvisioningError
      ? error
      : new ProvisioningError("provisioning.start_failed")
  }
}

/**
 * A failed start undone (review M2): everything listed, then each name
 * this start may have made, removed and checked gone (a `run` killed at
 * its time limit may still be finishing in the daemon). Anything of the
 * shop left: `provisioning.start_rollback_incomplete`, never silence.
 */
export async function rollBack(rt: Runtime, shop: DockerShop): Promise<void> {
  try {
    await stopShop(rt, shop)
    for (const role of ["shared", "server", "worker", "redis", "web"] as const) {
      await removeContainer(rt.bin, containerName(shop, role))
    }
    if ((await ownedIds(rt, shop)).length > 0) {
      throw new ProvisioningError("provisioning.start_rollback_incomplete")
    }
  } catch {
    throw new ProvisioningError("provisioning.start_rollback_incomplete")
  }
}

/** The ids of every container of the shop, any state, readable or not. */
async function ownedIds(rt: Runtime, shop: DockerShop): Promise<string[]> {
  const out = await dockerOk(
    rt.bin,
    idsByLabelsArgs({ [LABELS.managed]: MANAGED_BY, [LABELS.tenant]: shop.tenant_id }),
    "provisioning.docker_failed",
    QUICK_MS
  )
  return out
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
}

/**
 * Every container of the shop stopped (SIGTERM and Medusa's graceful
 * shutdown first) and removed: backends, a running command, the events
 * Redis. Its network and the Redis's volume stay (the queued events and
 * checkpoints survive); they go with the store.
 */
export async function stopShop(rt: Runtime, shop: DockerShop): Promise<void> {
  // Backends first, so none writes to a Redis already gone
  await stopContainers(rt, shop, (each) => each.role !== "redis")
  await stopContainers(rt, shop, (each) => each.role === "redis")
  // By id, every container carrying the shop's labels, a line this code cannot read
  // included (review M2c); then checked: none may be left
  for (const id of await ownedIds(rt, shop)) {
    await dockerOk(rt.bin, forceRemoveArgs(id), "provisioning.docker_failed", STOP_MS)
  }
  if ((await ownedIds(rt, shop)).length > 0) {
    throw new ProvisioningError("provisioning.docker_failed")
  }
}

async function stopContainers(
  rt: Runtime,
  shop: DockerShop,
  which: (each: Listed) => boolean
): Promise<void> {
  const running = (await ownedContainers(rt, shop)).filter(
    (each) => (each.state === "running" || each.state === "restarting") && which(each)
  )
  for (const each of running) {
    await docker(rt.bin, stopArgs(each.name), STOP_MS)
  }
}

async function removeContainers(
  rt: Runtime,
  shop: DockerShop,
  which: (each: Listed) => boolean
): Promise<void> {
  for (const each of (await ownedContainers(rt, shop)).filter(which)) {
    await dockerOk(rt.bin, forceRemoveArgs(each.name), "provisioning.docker_failed", STOP_MS)
  }
}

/** The shop's network and events volume, once no container of it is left. */
export async function removeShopResources(rt: Runtime, shop: DockerShop): Promise<void> {
  if ((await ownership(rt, "network", webNetworkOf(shop), shop)) === "ours") {
    await dockerOk(rt.bin, networkRemoveArgs(webNetworkOf(shop)), "provisioning.docker_failed")
  }
  if ((await ownership(rt, "network", shop.network, shop)) === "ours") {
    await dockerOk(rt.bin, networkRemoveArgs(shop.network), "provisioning.docker_failed")
  }
  const volume = volumeOf(shop)
  if ((await ownership(rt, "volume", volume, shop)) === "ours") {
    await dockerOk(rt.bin, volumeRemoveArgs(volume), "provisioning.docker_failed")
  }
}

/** Whether every process of the layout, the events Redis and the storefront (`web`) run. */
export function allRunning(owned: readonly Listed[], layout: ShopLayout): boolean {
  const running = new Set(owned.filter((each) => each.state === "running").map((c) => c.role))
  return (
    running.has("redis") && running.has("web") && rolesOf(layout).every((role) => running.has(role))
  )
}

/** The backend's `/health` over the platform network: status and time, never its body. */
export async function healthAt(
  base: string
): Promise<{ status: number | null; latency_ms: number | null }> {
  const started = Date.now()
  try {
    const answer = await fetch(`${base}/health`, {
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    })
    await answer.body?.cancel()
    return { status: answer.status, latency_ms: Date.now() - started }
  } catch {
    return { status: null, latency_ms: null }
  }
}

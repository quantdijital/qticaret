import { ProvisioningError } from "../provisioner"
import { forceRemoveArgs, listByLabelsArgs, listedContainers } from "./args"
import type { Listed } from "./args"
import { cliRunEnv, docker, dockerOk } from "./docker-cli"
import { LABELS, MANAGED_BY, containerName, labelsOf } from "./names"
import type { DockerShop } from "./names"
import {
  BACKEND_LIMITS,
  HEAP_MB,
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
  args: string[],
  shop: DockerShop
): Promise<"absent" | "ours"> {
  const answer = await docker(rt.bin, args, QUICK_MS)
  if (answer.code !== 0) {
    return "absent"
  }
  let labels: Record<string, string> | null
  try {
    labels = JSON.parse(answer.stdout) as Record<string, string> | null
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
  if ((await ownership(rt, networkInspectLabelsArgs(shop.network), shop)) === "absent") {
    await dockerOk(rt.bin, networkCreateArgs(shop.network, labels), "provisioning.docker_failed")
  }
  const volume = volumeOf(shop)
  if ((await ownership(rt, volumeInspectLabelsArgs(volume), shop)) === "absent") {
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
    redisRunArgs({ name, image: rt.redisImage, network: shop.network, volume, labels }),
    "provisioning.docker_failed",
    RUN_MS
  )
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
    NODE_OPTIONS: `--conditions=qt-compiled --max-old-space-size=${String(HEAP_MB[role])}`,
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
  alias: string
): Promise<void> {
  try {
    await removeContainers(rt, shop, (each) => each.role !== "redis")
    await ensureEventsRedis(rt, shop)
    for (const role of rolesOf(layout)) {
      const cli = cliRunEnv(backendEnv(rt, shop, env, role))
      const args = backendRunArgs({
        name: containerName(shop, role),
        image: rt.image,
        network: rt.network,
        // The worker answers no HTTP: no address
        alias: role === "worker" ? null : alias,
        shopNetwork: shop.network,
        labels: labelsOf(shop, role),
        envNames: cli.names,
        limits: BACKEND_LIMITS[role],
      })
      const answer = await docker(rt.bin, args, RUN_MS, cli.env)
      if (answer.code !== 0) {
        throw new ProvisioningError("provisioning.start_failed")
      }
    }
  } catch (error) {
    await stopShop(rt, shop).catch(() => undefined)
    throw error instanceof ProvisioningError
      ? error
      : new ProvisioningError("provisioning.start_failed")
  }
}

/**
 * Every container of the shop stopped (SIGTERM and Medusa's graceful
 * shutdown first) and removed: backends, a running command, the events
 * Redis. Its network and the Redis's volume stay (the queued events and
 * checkpoints survive); they go with the store.
 */
export async function stopShop(rt: Runtime, shop: DockerShop): Promise<void> {
  const owned = await ownedContainers(rt, shop)
  // Backends first, so none writes to a Redis already gone
  const order = [...owned].sort((a, b) => Number(a.role === "redis") - Number(b.role === "redis"))
  for (const each of order.filter((c) => c.state === "running" || c.state === "restarting")) {
    await docker(rt.bin, stopArgs(each.name), STOP_MS)
  }
  await removeContainers(rt, shop, () => true)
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
  if ((await ownership(rt, networkInspectLabelsArgs(shop.network), shop)) === "ours") {
    await dockerOk(rt.bin, networkRemoveArgs(shop.network), "provisioning.docker_failed")
  }
  const volume = volumeOf(shop)
  if ((await ownership(rt, volumeInspectLabelsArgs(volume), shop)) === "ours") {
    await dockerOk(rt.bin, volumeRemoveArgs(volume), "provisioning.docker_failed")
  }
}

/** Whether every process of the layout and the events Redis run. */
export function allRunning(owned: readonly Listed[], layout: ShopLayout): boolean {
  const running = new Set(owned.filter((each) => each.state === "running").map((c) => c.role))
  return running.has("redis") && rolesOf(layout).every((role) => running.has(role))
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

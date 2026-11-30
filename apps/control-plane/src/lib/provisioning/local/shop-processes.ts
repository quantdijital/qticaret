import { existsSync } from "node:fs"
import { z } from "@medusajs/framework/zod"
import { ProvisioningError } from "../provisioner"
import type { ShopLayout } from "./layout"
import {
  backendProcess,
  ownedProcessPid,
  startProcess,
  stopProcess,
  workerProcess,
} from "./process"

/**
 * A local shop as one process (today's default, `shared`) or split in two
 * (adr/0091 §5): the backend as `MEDUSA_WORKER_MODE=server` (HTTP only)
 * and a worker (`worker`: subscribers, scheduled jobs, workflows), Medusa's
 * Redis event bus and workflow engine between them, as the deployed shops
 * will run. One switch for every local shop, the control plane's
 * `CP_LOCAL_SHOP_SPLIT`: a developer tries the split on all of them at
 * their next start and turns it off the same way; no shop record or
 * migration of the control plane carries it.
 *
 * The two start and stop together, never one at a time: a pair in any
 * other state (one alive, or a process of the other mode left over) is
 * stopped whole and started whole, so a `shared` process never runs beside
 * a worker (each would run the scheduled jobs).
 */

export const LOCAL_SPLIT_ENV = {
  // adr/0091 §5: local shops as server + worker (Redis between them) from their next
  // start; off (unset): one process, as always. Needs REDIS_URL
  CP_LOCAL_SHOP_SPLIT: z.enum(["on", "off"]).optional(),
}

/** What each process of a split shop gets on top of the shop's runtime env. */
export const SPLIT_ENV = {
  server: { MEDUSA_WORKER_MODE: "server", MEDUSA_REDIS_MODULES: "on" },
  // Medusa's admin is off in a worker anyway (backend lib/runtime/env.ts adminDisabled)
  worker: { MEDUSA_WORKER_MODE: "worker", MEDUSA_REDIS_MODULES: "on", MEDUSA_ADMIN: "off" },
} as const

/**
 * A split shop's commands: on the Redis modules too, so `db:migrate` makes
 * the Redis workflow engine's tables and a script's events reach the
 * worker. Medusa's commands run as `server` themselves.
 */
export const SPLIT_COMMAND_ENV = { MEDUSA_REDIS_MODULES: "on" } as const

/** Whether the shop's pair is up: the backend, and the worker when split. */
export async function pairState(layout: ShopLayout, port: number) {
  const server = (await ownedProcessPid(backendProcess(layout, port))) !== null
  const worker = (await ownedProcessPid(workerProcess(layout, port))) !== null
  // A worker's pid file left by one that died: the backend beside it runs as `server`
  const wasSplit = worker || existsSync(layout.workerPidFile)
  return { server, worker, wasSplit }
}

/** Whether the pair is already as the switch wants it (nothing to start). */
export async function pairUp(layout: ShopLayout, port: number, split: boolean): Promise<boolean> {
  const state = await pairState(layout, port)
  return state.server && (split ? state.worker : !state.wasSplit)
}

/** Both of the shop's processes stopped, the backend first (no new requests), then the worker. */
export async function stopPair(layout: ShopLayout, port: number): Promise<void> {
  await stopProcess(backendProcess(layout, port))
  await stopProcess(workerProcess(layout, port))
}

/**
 * The shop's process(es) as the switch says, from `env` (its runtime env).
 * Left as it is when already so; otherwise stopped whole and started whole.
 * A worker that cannot start takes its backend down with it.
 */
export async function startPair(
  layout: ShopLayout,
  port: number,
  env: Record<string, string>,
  split: boolean
): Promise<void> {
  if (split && !env["REDIS_URL"]) {
    // A server's events would never reach the worker (the backend refuses to boot too)
    throw new ProvisioningError("provisioning.split_needs_redis")
  }
  if (await pairUp(layout, port, split)) {
    return
  }
  // Also drops a dead worker's pid file (stopProcess), so the next start reads the state right
  await stopPair(layout, port)
  if (!split) {
    await startProcess(backendProcess(layout, port), env)
    return
  }
  await startProcess(workerProcess(layout, port), { ...env, ...SPLIT_ENV.worker })
  try {
    await startProcess(backendProcess(layout, port), { ...env, ...SPLIT_ENV.server })
  } catch (error) {
    await stopPair(layout, port)
    throw error
  }
}

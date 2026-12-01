import { z } from "@medusajs/framework/zod"
import type { ContainerLimits } from "./args"

/**
 * Every limit a Docker shop's containers run under (adr/0091 §6: "we set
 * the limits"), in one place: the defaults here, each role overridable by
 * one variable (`CP_DOCKER_LIMITS_<ROLE>`, docs/08). The defaults are
 * sized for one shop in one shared process on a server with ~8 GB free
 * (the first box, owner 2026-11-30), from the measurements of adr/0091 Ek
 * 2026-11-30 and F16.4: shared idle ≈ 395–440 MiB, start peak ≈ 611 MB;
 * server ≈ 397, worker ≈ 370 MiB; the events Redis ≈ 4–5 MiB; the
 * storefront (`web`) ≈ 51 MiB idle, ≈ 115 MiB after 50 page requests (#612).
 */

/** A Node process's container: its limits and its heap cap (MB, under the memory limit). */
export interface ProcessLimits extends ContainerLimits {
  heap_mb: number
}

/** The events Redis's container and its own `maxmemory` (under the container's limit). */
export interface RedisLimits extends ContainerLimits {
  maxmemory_mb: number
}

export interface ShopLimits {
  shared: ProcessLimits
  server: ProcessLimits
  worker: ProcessLimits
  /** A one-off command (migrate, bootstrap, samples…): the heaviest is the samples' media. */
  command: ProcessLimits
  redis: RedisLimits
  /** The shop's storefront (Next's standalone server). */
  web: ProcessLimits
}

export const DEFAULT_LIMITS: Readonly<ShopLimits> = {
  shared: { memory: "1024m", cpus: "1.5", pids: 512, tmp: "256m", heap_mb: 640 },
  server: { memory: "896m", cpus: "1.5", pids: 512, tmp: "128m", heap_mb: 576 },
  worker: { memory: "896m", cpus: "1", pids: 512, tmp: "256m", heap_mb: 576 },
  command: { memory: "1536m", cpus: "1.5", pids: 256, tmp: "256m", heap_mb: 1024 },
  redis: { memory: "128m", cpus: "0.25", pids: 64, tmp: "8m", maxmemory_mb: 64 },
  web: { memory: "384m", cpus: "1", pids: 128, tmp: "64m", heap_mb: 256 },
}

type Role = keyof ShopLimits

const SIZE = /^[1-9][0-9]{0,5}[mg]$/
const CPUS = /^(?:[1-9][0-9]?|0)(?:\.[0-9]{1,2})?$/

/** Megabytes of a Docker size (`896m`, `2g`). */
export const megabytes = (size: string): number =>
  Number(size.slice(0, -1)) * (size.endsWith("g") ? 1024 : 1)

/**
 * `memory=1024m,cpus=1.5,pids=512,tmp=256m,heap=640` (Redis: `maxmemory=64`
 * instead of `heap`), any subset, over the role's default; null when a key
 * or value is not one of these, or the heap (or maxmemory) does not fit
 * well under the memory limit (at most 80 % of it).
 */
export function parseLimits<T extends ProcessLimits | RedisLimits>(
  value: string,
  base: T
): T | null {
  const made: Record<string, string | number> = { ...base }
  const own = "heap_mb" in base ? "heap" : "maxmemory"
  for (const part of value.split(",").map((each) => each.trim())) {
    const [key, raw, extra] = part.split("=")
    if (key === undefined || raw === undefined || extra !== undefined) {
      return null
    }
    if ((key === "memory" || key === "tmp") && SIZE.test(raw)) {
      made[key] = raw
    } else if (key === "cpus" && CPUS.test(raw) && Number(raw) > 0) {
      made[key] = raw
    } else if (key === "pids" && /^[0-9]{2,4}$/.test(raw) && Number(raw) >= 16) {
      made[key] = Number(raw)
    } else if (key === own && /^[1-9][0-9]{1,5}$/.test(raw)) {
      made[own === "heap" ? "heap_mb" : "maxmemory_mb"] = Number(raw)
    } else {
      return null
    }
  }
  const limits = made as unknown as T
  const inner = "heap_mb" in limits ? limits.heap_mb : limits.maxmemory_mb
  return inner <= megabytes(limits.memory) * 0.8 ? limits : null
}

const VARIABLE = (role: Role) =>
  `CP_DOCKER_LIMITS_${role.toUpperCase() as Uppercase<Role>}` as const

const limitVariable = (role: Role) =>
  z
    .string()
    .max(200)
    .refine(
      (value) => parseLimits(value, DEFAULT_LIMITS[role]) !== null,
      `must be key=value pairs (memory, cpus, pids, tmp, ${role === "redis" ? "maxmemory" : "heap"}), the ${role === "redis" ? "maxmemory" : "heap"} at most 80 % of the memory`
    )
    .optional()

export const DOCKER_LIMITS_ENV = {
  CP_DOCKER_LIMITS_SHARED: limitVariable("shared"),
  CP_DOCKER_LIMITS_SERVER: limitVariable("server"),
  CP_DOCKER_LIMITS_WORKER: limitVariable("worker"),
  CP_DOCKER_LIMITS_COMMAND: limitVariable("command"),
  CP_DOCKER_LIMITS_REDIS: limitVariable("redis"),
  CP_DOCKER_LIMITS_WEB: limitVariable("web"),
}

/** The limits the env names, each unset role at its default. */
export function limitsOf(
  env: Partial<Record<`CP_DOCKER_LIMITS_${Uppercase<Role>}`, string | undefined>>
): ShopLimits {
  const of = <T extends ProcessLimits | RedisLimits>(role: Role, base: T): T => {
    const value = env[VARIABLE(role)]
    return (value === undefined ? null : parseLimits(value, base)) ?? base
  }
  return {
    shared: of("shared", DEFAULT_LIMITS.shared),
    server: of("server", DEFAULT_LIMITS.server),
    worker: of("worker", DEFAULT_LIMITS.worker),
    command: of("command", DEFAULT_LIMITS.command),
    redis: of("redis", DEFAULT_LIMITS.redis),
    web: of("web", DEFAULT_LIMITS.web),
  }
}

/** The storefront's heap capped (its image has no condition of its own). */
export const webNodeOptions = (limits: ProcessLimits): string =>
  `--max-old-space-size=${String(limits.heap_mb)}`

/** The image's condition kept (docs/08), the heap capped. */
export const nodeOptions = (limits: ProcessLimits): string =>
  `--conditions=qt-compiled --max-old-space-size=${String(limits.heap_mb)}`

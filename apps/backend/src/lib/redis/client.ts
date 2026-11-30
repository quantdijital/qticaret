import type Redis from "ioredis"
import { createRedisClient as createClient } from "@qticaret/server-kit"
import { errorSummary, logger } from "../logging"

/**
 * The shared Redis client (`@qticaret/server-kit`, adr/0061) with its
 * outage logged under `<name>.redis_error`, once a minute.
 */
export function createRedisClient(redisUrl: string, name: string): Redis {
  return createClient(
    redisUrl,
    (error) => {
      logger.warn({ event: `${name}.redis_error`, err: errorSummary(error) })
    },
    { readyCheck: false }
  )
}

/**
 * Options for the clients Medusa opens on `REDIS_URL` (sessions, locks):
 * a Docker shop's own user on the shared Redis may not run INFO (control
 * plane docker/redis-acl.ts), and ioredis's ready check is an INFO. Refused,
 * ioredis warns on every connection and goes on as ready anyway.
 */
export const SHARED_REDIS_OPTIONS = { enableReadyCheck: false } as const

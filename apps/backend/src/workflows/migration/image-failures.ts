import { isPlanLimitError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { ImageRefused } from "../../lib/migration/image-fetch"

/** A picture that failed on our side, not one the old site or its bytes refused. */
export const STORE_FAILED = "migration.image_store_failed"

/** A plan storage refusal as the picture's own (`migration.image_plan_limit`); `undo` on any failure. */
export async function withinStorage<T>(
  work: () => Promise<T>,
  undo?: () => Promise<unknown>
): Promise<T> {
  try {
    return await work()
  } catch (error) {
    try {
      await undo?.()
    } catch (cleanup) {
      // The clean-up's failure is logged; the picture's own error goes on as it was
      logger.warn({ event: "migration.image_cleanup_failed", err: errorSummary(cleanup) })
    }
    if (!isPlanLimitError(error)) {
      throw error
    }
    throw new ImageRefused("migration.image_plan_limit")
  }
}

/**
 * A failure no `ImageRefused` names (storage, the media library, the
 * database): the picture's own row in the report (`STORE_FAILED`, not a
 * refused picture), logged as an error by its record and never its
 * address; the run goes on.
 */
export function storeFailed(event: string, record: string, error: unknown): string {
  logger.error({ event, record, err: errorSummary(error) })
  return STORE_FAILED
}

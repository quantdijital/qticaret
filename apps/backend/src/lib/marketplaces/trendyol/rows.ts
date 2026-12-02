import { z } from "@medusajs/framework/zod"

/**
 * A page's rows checked one by one (security review O2): the page's
 * envelope is strict, a row of a shape we do not know is skipped and
 * counted, never the whole read failed for it. The caller logs the count
 * and records one issue; the read goes on.
 */
export function rowsOf<T>(
  schema: z.ZodType<T>,
  rows: readonly unknown[]
): { rows: T[]; skipped: number } {
  const out: T[] = []
  let skipped = 0
  for (const row of rows) {
    const parsed = schema.safeParse(row)
    if (parsed.success) {
      out.push(parsed.data)
    } else {
      skipped += 1
    }
  }
  return { rows: out, skipped }
}

/** A page's envelope: its rows unchecked (`rowsOf`), at most `max` of them. */
export const pageOf = (max: number) =>
  z.object({
    content: z.array(z.unknown()).max(max).default([]),
    totalPages: z.number().int().nonnegative().optional(),
  })

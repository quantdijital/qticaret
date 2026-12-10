import type { MedusaContainer } from "@medusajs/framework/types"
import { createTtlCache } from "../../../../lib/cache"
import { logger } from "../../../../lib/logging"
import { INSIGHT_RULES, insightsOf } from "../../../../lib/insights"
import type { Insight, InsightInput, InsightPart } from "../../../../lib/insights"
import { PART_LOADERS, readWeeks } from "./parts"
import type { Weeks } from "./parts"

/**
 * The dashboard's insights (Öne çıkanlar), read without a model call:
 * each part's numbers are read once a quarter hour for the shop (one
 * instance per shop, adr/0001), and only the parts the asker may read.
 */

// Insights are about weeks: a quarter hour old is fresh enough, and spares
// the order module two weeks of totals on every visit
const TTL_MS = 15 * 60_000

const PARTS = [...new Set(INSIGHT_RULES.map((rule) => rule.part))]

interface Held<T> {
  at: number
  value: T
}

const weeksCache = createTtlCache<Held<Weeks>>({ ttlMs: TTL_MS, maxEntries: 1 })
const partsCache = createTtlCache<Held<unknown>>({ ttlMs: TTL_MS, maxEntries: PARTS.length })

const weeksOf = (scope: MedusaContainer) =>
  weeksCache("weeks", async () => ({ at: Date.now(), value: await readWeeks(scope) }))

async function partOf<P extends InsightPart>(
  scope: MedusaContainer,
  part: P
): Promise<Held<NonNullable<InsightInput[P]>>> {
  const held = await partsCache(part, async () => {
    const weeks = await weeksOf(scope)
    return { at: weeks.at, value: await PART_LOADERS[part](scope, weeks.value) }
  })
  return held as Held<NonNullable<InsightInput[P]>>
}

export interface InsightsAnswer {
  insights: Insight[]
  /** When the oldest number behind them was read. */
  generated_at: string
}

/** The insights of the parts `allowed` says the asker may read, ranked. */
export async function readInsights(
  scope: MedusaContainer,
  allowed: (part: InsightPart) => boolean
): Promise<InsightsAnswer> {
  const parts = PARTS.filter(allowed)
  // One part that fails (a module down) leaves the others' insights standing
  const settled = await Promise.allSettled(parts.map((part) => partOf(scope, part)))
  const held = parts.flatMap((part, index) => {
    const result = settled[index]
    if (result?.status === "fulfilled") {
      return [[part, result.value] as const]
    }
    logger.warn({ event: "dashboard.insights_part_failed", part }, "insights part")
    return []
  })
  const input: InsightInput = Object.fromEntries(held.map(([part, entry]) => [part, entry.value]))
  const oldest = held.reduce((at, [, entry]) => Math.min(at, entry.at), Date.now())
  return { insights: insightsOf(input), generated_at: new Date(oldest).toISOString() }
}

/** Tests start from empty caches. */
export function clearInsightsCache(): void {
  weeksCache.clear()
  partsCache.clear()
}

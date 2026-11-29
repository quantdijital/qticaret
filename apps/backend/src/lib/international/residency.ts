import { z } from "@medusajs/framework/zod"

/**
 * The buyer's citizenship and residence declaration (docs/24 D1-6), kept
 * on the cart by its own store route alone (`qt_` is refused from a
 * storefront) and copied to the order with the cart's metadata. Two
 * answers and when they were given; nothing else about the buyer.
 */
export const RESIDENCY_KEY = "qt_residency"

/** What the storefront sends: both answers, nothing else. */
export const ResidencyAnswers = z
  .object({
    turkish_citizen: z.boolean(),
    resident_in_turkey: z.boolean(),
  })
  .strict()
export type ResidencyAnswersType = z.infer<typeof ResidencyAnswers>

export interface ResidencyRecord extends ResidencyAnswersType {
  declared_at: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The declaration kept on a cart's or an order's metadata, or null (none, or malformed). */
export function residencyOf(metadata: unknown): ResidencyRecord | null {
  const kept = isRecord(metadata) ? metadata[RESIDENCY_KEY] : undefined
  if (!isRecord(kept)) {
    return null
  }
  const { turkish_citizen: citizen, resident_in_turkey: resident, declared_at: declaredAt } = kept
  if (typeof citizen !== "boolean" || typeof resident !== "boolean") {
    return null
  }
  return {
    turkish_citizen: citizen,
    resident_in_turkey: resident,
    declared_at: typeof declaredAt === "string" ? declaredAt : "",
  }
}

/**
 * A service sold to a Turkish citizen resident in Turkey is paid in lira
 * (Decree No. 32's Communiqué m.8/7; docs/26 §9): its exceptions (a party
 * with no citizen bond, work abroad, accommodation) do not cover a service
 * given in Turkey to a resident citizen.
 */
export const mustPayInLira = (answers: ResidencyAnswersType): boolean =>
  answers.turkish_citizen && answers.resident_in_turkey

export interface ResidencyFacts {
  /** The cart's currency, lower-case. */
  currency: string
  /** The shop asks the declaration and the cart holds a service product. */
  asked: boolean
  declaration: ResidencyAnswersType | null
}

/**
 * Why a cart may not be paid for on its declaration, null when it may: a
 * lira cart, or one the shop asks nothing of, never; otherwise a missing
 * declaration, or a resident citizen's (moved to the lira region instead).
 */
export function residencyIssue(facts: ResidencyFacts): { key: string; field: string } | null {
  if (facts.currency === "try" || !facts.asked) {
    return null
  }
  if (!facts.declaration) {
    return { key: "international.residency_required", field: "residency" }
  }
  return mustPayInLira(facts.declaration)
    ? { key: "international.resident_in_lira", field: "residency" }
    : null
}

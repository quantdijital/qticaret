import { setTimeout as sleep } from "node:timers/promises"
import type {
  ILockingModule,
  IPromotionModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { RetryableError, ValidationError } from "../../lib/errors"
import { errorSummary, logger } from "../../lib/logging"
import { isLockBusy } from "../pricing/price-history"
import { usageKeys, usageRefusal } from "./usage-limits"
import type { CodeUse, LimitedPromotion } from "./usage-limits"

type Container = Pick<MedusaContainer, "resolve">

/** The locks a completing cart holds on its codes' limits; released by the same owner only. */
export interface UsageClaim {
  keys: string[]
  owner: string
}

/** Well past a checkout's run (security review M1): a crashed one frees its codes by then. */
export const USAGE_LOCK_EXPIRE_SECONDS = 60
/** A checkout waits this long for another one using the same limited code. */
export const USAGE_LOCK_WAIT_MS = 30_000
const RETRY_MS = 200

interface Adjustment {
  code?: string | null
  promotion_id?: string | null
  amount?: unknown
}
interface CartRow {
  items?: ({ adjustments?: (Adjustment | null)[] | null } | null)[] | null
  shipping_methods?: ({ adjustments?: (Adjustment | null)[] | null } | null)[] | null
}

/**
 * The codes Medusa will count when it places the cart's order: the ones
 * its adjustments carry (`registerUsageStep` reads the same), with what
 * each takes off. A code on the cart that takes nothing (its limit already
 * reached at the last refresh) is not counted, and not refused here.
 */
async function codeUsesOf(container: Container, cartId: string): Promise<CodeUse[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "cart",
    fields: [
      "items.adjustments.code",
      "items.adjustments.promotion_id",
      "items.adjustments.amount",
      "shipping_methods.adjustments.code",
      "shipping_methods.adjustments.promotion_id",
      "shipping_methods.adjustments.amount",
    ],
    filters: { id: cartId },
  })
  const cart = (data[0] ?? {}) as CartRow
  const lines = [...(cart.items ?? []), ...(cart.shipping_methods ?? [])]
  const uses = new Map<string, CodeUse>()
  for (const adjustment of lines.flatMap((line) => line?.adjustments ?? [])) {
    // Medusa counts by code; the id finds the promotion even if its code changes meanwhile
    if (adjustment?.code && adjustment.promotion_id) {
      const amount = Number(adjustment.amount ?? 0)
      const use = uses.get(adjustment.code) ?? {
        code: adjustment.code,
        promotion_id: adjustment.promotion_id,
        amount: 0,
      }
      use.amount += Number.isFinite(amount) ? amount : 0
      uses.set(adjustment.code, use)
    }
  }
  return [...uses.values()]
}

async function limitedPromotions(
  container: Container,
  uses: readonly CodeUse[]
): Promise<LimitedPromotion[]> {
  if (uses.length === 0) {
    return []
  }
  const promotions = await container
    .resolve<IPromotionModuleService>(Modules.PROMOTION)
    .listPromotions(
      { id: [...new Set(uses.map((use) => use.promotion_id))] },
      { relations: ["campaign", "campaign.budget"] }
    )
  return promotions
}

const locking = (container: Container) => container.resolve<ILockingModule>(Modules.LOCKING)

async function release(container: Container, keys: readonly string[], owner: string) {
  for (const key of keys) {
    try {
      await locking(container).release(key, { ownerId: owner })
    } catch (error) {
      // Expired or taken over: its expiry frees it in any case
      logger.warn({ event: "promotions.usage_lock_release_failed", key, err: errorSummary(error) })
    }
  }
}

/** One key, waited for while another checkout holds it (Medusa's `acquireLockStep` loop). */
async function acquire(container: Container, key: string, owner: string, deadline: number) {
  for (;;) {
    try {
      await locking(container).acquire(key, {
        ownerId: owner,
        expire: USAGE_LOCK_EXPIRE_SECONDS,
      })
      return
    } catch (error) {
      if (!isLockBusy(error)) {
        throw error
      }
      if (Date.now() >= deadline) {
        throw new RetryableError("promotions.code_busy", { cause: error })
      }
    }
    await sleep(RETRY_MS)
  }
}

/**
 * A completing cart's hold on the limits of its codes (a promotion's
 * number of uses, its campaign's budget): every checkout using one of
 * them waits for the one before to place its order or fail, then reads
 * the limit again. One without a use left is refused here, before its
 * order is made and before its payment is authorized, with
 * `promotions.limit_reached`. Medusa's own count (`registerUsage`, row
 * locked) still runs after; this keeps a refused checkout from making an
 * order first. Keys are taken in one order (no two checkouts wait on each
 * other), expire with Medusa's cart lock, and are let go by the hook's
 * compensation (a failed checkout) or `order.placed` (a placed one).
 */
export async function claimCodeUsage(
  container: Container,
  cartId: string
): Promise<UsageClaim | null> {
  const uses = await codeUsesOf(container, cartId)
  const keys = usageKeys(await limitedPromotions(container, uses))
  if (keys.length === 0) {
    return null
  }
  const deadline = Date.now() + USAGE_LOCK_WAIT_MS
  const held: string[] = []
  try {
    for (const key of keys) {
      await acquire(container, key, cartId, deadline)
      held.push(key)
    }
    // Read again under the locks: the checkout before may have used the last one
    const refusal = usageRefusal(await limitedPromotions(container, uses), uses)
    if (refusal) {
      throw new ValidationError(refusal, { field: "promo_codes" })
    }
  } catch (error) {
    await release(container, held, cartId)
    throw error
  }
  return { keys, owner: cartId }
}

export async function releaseCodeUsage(
  container: Container,
  claim: UsageClaim | null | undefined
): Promise<void> {
  if (claim) {
    await release(container, claim.keys, claim.owner)
  }
}

/**
 * The holds of a cart whose order was placed: its codes' uses are counted
 * by now. Let go by the caller as soon as its run returns (security review
 * M1), and by `order.placed` for a run no caller of ours waited on; a
 * failure is logged, the holds expire in any case. Never throws.
 */
export async function releaseCartCodeUsage(container: Container, cartId: string): Promise<void> {
  try {
    const promotions = await limitedPromotions(container, await codeUsesOf(container, cartId))
    await release(container, usageKeys(promotions, { evenUnlimited: true }), cartId)
  } catch (error) {
    logger.warn({ event: "promotions.usage_release_failed", cartId, err: errorSummary(error) })
  }
}

import { z } from "@medusajs/framework/zod"
import { defineSection } from "./define"

/**
 * The ready-made marketing automations (docs/27 M4): each its own switch
 * and one or two values, all off until the shop turns them on. Every one
 * is a commercial e-mail: it goes only to an address with e-mail consent
 * and carries its one-click way out (adr/0038). The abandoned cart
 * reminder keeps its own switch under `marketing`.
 */
export interface AutomationSettings {
  /** A new subscriber or member who consented gets one welcome e-mail. */
  welcome_enabled: boolean
  /** Hours after the consent the welcome goes. */
  welcome_delay_hours: number
  /** An active promotion whose code the welcome shows; null for none. */
  welcome_promotion_id: string | null
  /** A delivered order's customer is asked to review what they bought. */
  review_request_enabled: boolean
  /** Days after delivery the request goes. */
  review_request_days: number
  /** A customer who has not ordered for this long is invited back, once per last order. */
  winback_enabled: boolean
  winback_days: number
  /** An active promotion whose code the win-back shows; null for none. */
  winback_promotion_id: string | null
  /** A product on a customer's wishlist that got cheaper is told to them. */
  price_drop_enabled: boolean
  /** The least drop, in percent, against the price the customer saw. */
  price_drop_percent: number
}

const promotionId = z
  .string()
  .regex(/^promo_[A-Za-z0-9]{1,60}$/)
  .nullable()

/** docs/27 M4: off until the shop turns each on, so a shop that does nothing sends nothing new. */
export const automationsSection = defineSection<AutomationSettings>(
  "automations",
  {
    welcome_enabled: z.boolean(),
    welcome_delay_hours: z.number().int().min(0).max(72),
    welcome_promotion_id: promotionId,
    review_request_enabled: z.boolean(),
    review_request_days: z.number().int().min(1).max(60),
    winback_enabled: z.boolean(),
    winback_days: z.number().int().min(30).max(365),
    winback_promotion_id: promotionId,
    price_drop_enabled: z.boolean(),
    price_drop_percent: z.number().int().min(5).max(50),
  },
  {
    welcome_enabled: false,
    welcome_delay_hours: 1,
    welcome_promotion_id: null,
    review_request_enabled: false,
    review_request_days: 7,
    winback_enabled: false,
    winback_days: 90,
    winback_promotion_id: null,
    price_drop_enabled: false,
    price_drop_percent: 10,
  }
)

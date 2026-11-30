import type { AutomationKey } from "@/features/settings/api/automations"

export type AutomationNumberField =
  "welcome_delay_hours" | "review_request_days" | "winback_days" | "price_drop_percent"
export type AutomationCouponField = "welcome_promotion_id" | "winback_promotion_id"

/** An automation's settings as Pazarlama > Otomasyonlar offers them. */
export interface AutomationParamSpec {
  field: AutomationNumberField
  choices: readonly number[]
  /** The field's label key, under `settings.marketing.automations.params`. */
  label: string
  /** How one choice reads. */
  unit: "hours" | "days" | "percent"
  coupon?: AutomationCouponField
}

/** The automations with settings, and the choices each offers (docs/27 M4). */
export const AUTOMATION_PARAMS: Partial<Record<AutomationKey, AutomationParamSpec>> = {
  welcome: {
    field: "welcome_delay_hours",
    choices: [0, 1, 3, 6, 24, 48],
    label: "welcomeDelay",
    unit: "hours",
    coupon: "welcome_promotion_id",
  },
  review_request: {
    field: "review_request_days",
    choices: [3, 5, 7, 10, 14, 21, 30],
    label: "reviewDays",
    unit: "days",
  },
  winback: {
    field: "winback_days",
    choices: [30, 60, 90, 120, 180, 365],
    label: "winbackDays",
    unit: "days",
    coupon: "winback_promotion_id",
  },
  price_drop: {
    field: "price_drop_percent",
    choices: [5, 10, 15, 20, 25, 30],
    label: "priceDropPercent",
    unit: "percent",
  },
}

/** The choices, with a stored value outside them kept so the field never reads empty. */
export const choicesWith = (choices: readonly number[], current: number): readonly number[] =>
  choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b)

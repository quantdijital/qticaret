import type {
  AutomationSettings,
  MarketingSettings,
} from "../../modules/platform-settings/sections"

/**
 * Whether a message switched under Pazarlama goes (adr/0036 Ek
 * 2026-11-10, docs/27 M4): the cart reminder by its own switch, each
 * automation by its own; any other name is off.
 */
export function marketingSwitchOn(
  name: string,
  marketing: Pick<MarketingSettings, "abandoned_cart_enabled">,
  automations: Pick<
    AutomationSettings,
    "welcome_enabled" | "review_request_enabled" | "winback_enabled" | "price_drop_enabled"
  >
): boolean {
  switch (name) {
    case "cart.reminder":
      return marketing.abandoned_cart_enabled
    case "automation.welcome":
      return automations.welcome_enabled
    case "automation.review_request":
      return automations.review_request_enabled
    case "automation.winback":
      return automations.winback_enabled
    case "automation.price_drop":
      return automations.price_drop_enabled
    default:
      return false
  }
}

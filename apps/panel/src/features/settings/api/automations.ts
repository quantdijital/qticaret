import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { z } from "zod"
import { sdk } from "@/lib/sdk"
import { useSaveCustomerMessage } from "./customer-messages"
import { useSaveSection } from "./sections"
import type { AutomationSettings, MarketingSettings } from "./sections"

/** The automations in the order the backend lists them (docs/27 M4). */
export const AUTOMATION_KEYS = [
  "welcome",
  "cart_reminder",
  "review_request",
  "winback",
  "price_drop",
  "back_in_stock",
] as const
export type AutomationKey = (typeof AUTOMATION_KEYS)[number]

const automationSchema = z.object({
  key: z.enum(AUTOMATION_KEYS),
  /** Its e-mail, as Ayarlar > Bildirimler edits it. */
  template: z.string(),
  enabled: z.boolean(),
  /** `automations`, `marketing`: a settings section's field; `template`: the message's own switch. */
  switch: z.enum(["automations", "marketing", "template"]),
  /** E-mails sent in the last 30 days (aggregate, no recipient). */
  sent_30d: z.number().int().min(0),
})
export type AutomationView = z.infer<typeof automationSchema>

const automationsSchema = z.object({ automations: z.array(automationSchema) })

export const AUTOMATIONS_KEY = ["marketing-automations"] as const

/** `GET /admin/marketing-automations`: every automation, its switch and 30-day count. */
export const automationsQuery = () =>
  queryOptions({
    queryKey: AUTOMATIONS_KEY,
    queryFn: async () =>
      automationsSchema.parse(await sdk.client.fetch<unknown>("/admin/marketing-automations"))
        .automations,
  })

/** The `automations` section's switch field of a ready-made automation. */
type SwitchField = Extract<keyof AutomationSettings, `${string}_enabled`>

/**
 * Turns an automation on or off where its switch lives: the `automations`
 * section, Pazarlama's cart reminder (`marketing`), or the stock alert
 * message's own switch. The list is read again after.
 */
export function useToggleAutomation() {
  const client = useQueryClient()
  const automations = useSaveSection<AutomationSettings>("automations")
  const marketing = useSaveSection<MarketingSettings>("marketing")
  const stock = useSaveCustomerMessage("stock.back_in_stock")
  return useMutation({
    mutationFn: async ({
      automation,
      enabled,
    }: {
      automation: AutomationView
      enabled: boolean
    }) => {
      if (automation.switch === "automations") {
        const field = `${automation.key}_enabled` as SwitchField
        await automations.mutateAsync({ [field]: enabled })
      } else if (automation.switch === "marketing") {
        await marketing.mutateAsync({ abandoned_cart_enabled: enabled })
      } else {
        await stock.mutateAsync({ enabled })
      }
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: AUTOMATIONS_KEY }),
        // The messages' list shows the same switches
        client.invalidateQueries({ queryKey: ["messaging", "customer-messages"] }),
      ])
    },
  })
}

/** Saves the automations' settings (delays, coupons); the list is read again after. */
export function useSaveAutomationSettings() {
  const client = useQueryClient()
  const save = useSaveSection<AutomationSettings>("automations")
  return useMutation({
    mutationFn: (values: Partial<AutomationSettings>) => save.mutateAsync(values),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: AUTOMATIONS_KEY }),
        client.invalidateQueries({ queryKey: ["messaging", "customer-messages"] }),
      ])
    },
  })
}

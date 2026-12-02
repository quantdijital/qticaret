import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { WorkflowResponse, createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import { createShippingOptionsWorkflow } from "@medusajs/medusa/core-flows"
import {
  MANUAL_FULFILLMENT_PROVIDER_ID,
  MARKETPLACE_OPTION_CODE,
} from "../../lib/shipping/carriers"
import type { MarketplaceChannelName } from "../../lib/marketplaces/types"
import { ensureShippingZoneStep } from "../shipping/shipping-options"
import { CHANNEL_NAMES } from "./issues"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A marketplace order's shipping method (T-P7a). Medusa packs a parcel
 * with the order's shipping option (`createOrderFulfillmentWorkflow` reads
 * `shipping_methods[0].shipping_option_id`): without one it would look up
 * an option by no id at all. The import gives every marketplace order one
 * method on a system option of the shop's: the manual provider (the
 * marketplace's carrier or the shop's own hands the parcel over, its
 * tracking comes back by our events), the default warehouse's Türkiye
 * zone and the default profile, hidden from the storefront
 * (`enabled_in_store` false) and from the panel's option list (its type
 * code). The method costs 0: what the buyer paid the marketplace is the
 * marketplace's (the order's payment is the lines' total, adr/0092 §2).
 */

/** The system option's type code: how it is found, and kept out of the shop's list. */
export const MARKETPLACE_SHIPPING_CODE = MARKETPLACE_OPTION_CODE

const OPTION_NAME = "Pazaryeri kargosu"

interface OptionRow {
  id: string
  type?: { code?: string | null } | null
}

export const createMarketplaceShippingOptionWorkflow = createWorkflow(
  "marketplace-create-shipping-option",
  () => {
    const place = ensureShippingZoneStep({ type: "shipping" as const })
    const created = createShippingOptionsWorkflow.runAsStep({
      input: transform({ place }, ({ place }) => [
        {
          name: OPTION_NAME,
          service_zone_id: place.service_zone_id,
          shipping_profile_id: place.shipping_profile_id,
          provider_id: MANUAL_FULFILLMENT_PROVIDER_ID,
          data: {},
          price_type: "flat" as const,
          prices: [{ currency_code: "try", amount: 0 }],
          type: { label: OPTION_NAME, description: OPTION_NAME, code: MARKETPLACE_SHIPPING_CODE },
          rules: [
            { attribute: "enabled_in_store", operator: "eq" as const, value: "false" },
            { attribute: "is_return", operator: "eq" as const, value: "false" },
          ],
        },
      ]),
    })
    return new WorkflowResponse(transform({ created }, ({ created }) => created[0]?.id ?? ""))
  }
)

/** True for the marketplace orders' system option (by its type code). */
export const isMarketplaceShippingOption = (option: {
  type?: { code?: string | null } | null
}): boolean => option.type?.code === MARKETPLACE_SHIPPING_CODE

/** The system option's id, made on first need. */
export async function marketplaceShippingOptionId(container: Container): Promise<string> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "shipping_option",
    fields: ["id", "type.code"],
    filters: { provider_id: MANUAL_FULFILLMENT_PROVIDER_ID },
  })
  const found = (data as unknown as OptionRow[]).find(isMarketplaceShippingOption)
  if (found) {
    return found.id
  }
  const { result } = await createMarketplaceShippingOptionWorkflow(
    container as MedusaContainer
  ).run()
  if (!result) {
    throw new Error("marketplaces.shipping_option_missing")
  }
  return result
}

/** The order's one shipping method: the channel's name, nothing to pay. */
export function marketplaceShippingMethod(channel: MarketplaceChannelName, optionId: string) {
  return {
    name: `${CHANNEL_NAMES[channel]} kargo`,
    amount: 0,
    shipping_option_id: optionId,
    data: {},
  }
}

/** Whether the order has a shipping method Medusa can pack with. */
export async function hasShippingOption(container: Container, orderId: string): Promise<boolean> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "shipping_methods.shipping_option_id"],
    filters: { id: orderId },
  })
  const order = data[0] as
    { shipping_methods?: ({ shipping_option_id?: string | null } | null)[] | null } | undefined
  return (order?.shipping_methods ?? []).some((method) => Boolean(method?.shipping_option_id))
}

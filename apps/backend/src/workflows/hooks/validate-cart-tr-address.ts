import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createCartWorkflow, updateCartWorkflow } from "@medusajs/medusa/core-flows"
import type { AddressFields } from "../../modules/tr-address/validation"
import { refusePlainDatedItems } from "../booking/cart/plain-items"
import { assertNewCartWithinLimits } from "../checkout/purchase-limit"
import { refuseSampleItems } from "../checkout/sample-items"
import { assertTrAddresses } from "../tr-address/assert-tr-addresses"
import { assertRegionSellable } from "../international/gate"
import {
  assertNewCartTurkeyInLira,
  assertUpdatedCartTurkeyInLira,
} from "../international/turkey-in-lira"

/**
 * Second line of defence for F1.4: the Store API middleware already rejects
 * bad Turkish addresses with field-level issues; these hooks also cover
 * carts created or updated by other workflows.
 */

type AddressInput = AddressFields | string | null | undefined

// A string is an existing address id; customer addresses are checked when
// saved (validate-customer-address-tr-address.ts).
const asFields = (value: AddressInput): AddressFields | undefined =>
  value && typeof value === "object" ? value : undefined

createCartWorkflow.hooks.validate(async ({ input }, { container }) => {
  const addresses: [string, AddressFields][] = []
  const shipping = asFields(input.shipping_address)
  const billing = asFields(input.billing_address)
  if (shipping) {
    addresses.push(["shipping_address", shipping])
  }
  if (billing) {
    addresses.push(["billing_address", billing])
  }
  await assertTrAddresses(container, addresses)
  // docs/24 §8.2 rule 1: no Turkish delivery or invoice address in a foreign-currency region
  await assertNewCartTurkeyInLira(
    container,
    input.region_id,
    shipping?.country_code,
    billing?.country_code
  )
  // Security review H1: the international region takes carts only while the shop sells abroad
  await assertRegionSellable(container, input.region_id)
  // A sample product is never sold (owner, 2026-11-28)
  await refuseSampleItems(container, input.items)
  // adr/0076 §5: a dated product's variant is added only through its booking route
  await refusePlainDatedItems(container, input.items)
  // S5: a product's most per order
  await assertNewCartWithinLimits(container, input.items)
})

updateCartWorkflow.hooks.validate(async ({ input }, { container }) => {
  const shipping = asFields(input.shipping_address)
  const billing = asFields(input.billing_address)
  // docs/24 §8.2 rule 1: no Turkish delivery or invoice address in a foreign-currency region
  await assertUpdatedCartTurkeyInLira(
    container,
    input.id,
    typeof input.region_id === "string" ? input.region_id : null,
    shipping?.country_code,
    // An invoice address sent as null clears it; an id is checked at checkout
    input.billing_address === null ? null : billing?.country_code
  )
  // Security review H1: moved into the international region only while the shop sells abroad
  if (typeof input.region_id === "string") {
    await assertRegionSellable(container, input.region_id)
  }
  if (!shipping && !billing) {
    return
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["shipping_address.*", "billing_address.*"],
    filters: { id: input.id },
  })
  const stored = data[0] as
    { shipping_address?: AddressFields | null; billing_address?: AddressFields | null } | undefined
  // Partial updates are checked merged over the stored address
  const addresses: [string, AddressFields][] = []
  if (shipping) {
    addresses.push(["shipping_address", { ...(stored?.shipping_address ?? {}), ...shipping }])
  }
  if (billing) {
    addresses.push(["billing_address", { ...(stored?.billing_address ?? {}), ...billing }])
  }
  await assertTrAddresses(container, addresses)
})

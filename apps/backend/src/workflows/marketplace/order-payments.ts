import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/** The provider of the import's own payment (scripts/bootstrap/constants.ts). */
export const SYSTEM_PAYMENT_PROVIDER = "pp_system_default"

/** The providers of every payment on the order (empty when it has none). */
export async function paymentProvidersOf(
  container: Pick<MedusaContainer, "resolve">,
  orderId: string
): Promise<(string | null)[]> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "payment_collections.payments.provider_id"],
    filters: { id: orderId },
  })
  const order = data[0] as
    | {
        payment_collections?:
          ({ payments?: ({ provider_id?: string | null } | null)[] | null } | null)[] | null
      }
    | undefined
  return (order?.payment_collections ?? []).flatMap((collection) =>
    (collection?.payments ?? []).map((payment) => payment?.provider_id ?? null)
  )
}

/**
 * Defence before a marketplace-driven cancel or part cancel (security
 * review 2026-12-02, M3): Medusa's cancel and our edit refund through the
 * order's own payment. A marketplace order's is the system provider's,
 * which moves no money; an order bound with any other provider's payment
 * (a card, a transfer) is not one to refund from here. No payment at all
 * refunds nothing, so it passes.
 */
export async function hasForeignPayment(
  container: Pick<MedusaContainer, "resolve">,
  orderId: string
): Promise<boolean> {
  const providers = await paymentProvidersOf(container, orderId)
  return providers.some((provider) => provider !== SYSTEM_PAYMENT_PROVIDER)
}

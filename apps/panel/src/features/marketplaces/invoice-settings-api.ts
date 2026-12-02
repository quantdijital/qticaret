import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { listingsKeyOf } from "@/features/marketplaces/listings-api"
import { sdk } from "@/lib/sdk"

/** Who invoices a channel's orders (T-P7b). */
export const INVOICE_BY = ["external", "ours"] as const
export type InvoiceBy = (typeof INVOICE_BY)[number]

/** How our invoice reaches the marketplace: a lasting link, or the PDF itself. */
export const INVOICE_DELIVERIES = ["link", "file"] as const
export type InvoiceDelivery = (typeof INVOICE_DELIVERIES)[number]

export interface InvoiceSettings {
  invoice_by: InvoiceBy
  invoice_delivery: InvoiceDelivery
}

export interface InvoiceSettingsAnswer extends InvoiceSettings {
  /** The documents this channel takes; the panel shows the others closed. */
  deliveries: InvoiceDelivery[]
  /** Whether a lasting link can be made here (the backend's address is https). */
  link_ready: boolean
}

const pathOf = (channel: MarketplaceChannel) => `/admin/marketplaces/${channel}/listing-settings`

interface SettingsAnswer {
  settings: Partial<InvoiceSettings>
  invoice_deliveries?: InvoiceDelivery[]
  invoice_link_ready?: boolean
}

const answerOf = (answer: SettingsAnswer): InvoiceSettingsAnswer => ({
  invoice_by: answer.settings.invoice_by ?? "external",
  invoice_delivery: answer.settings.invoice_delivery ?? "link",
  deliveries: answer.invoice_deliveries ?? [],
  link_ready: answer.invoice_link_ready ?? false,
})

/** `GET .../listing-settings`: the channel's invoice setting and what it takes. */
export const invoiceSettingsQuery = (channel: MarketplaceChannel) =>
  queryOptions({
    queryKey: [...listingsKeyOf(channel), "invoice-settings"],
    queryFn: async () => answerOf(await sdk.client.fetch<SettingsAnswer>(pathOf(channel))),
  })

/** Saves the invoice fields alone; a document the channel lacks is refused (400). */
export function useSaveInvoiceSettings(channel: MarketplaceChannel) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (settings: InvoiceSettings) =>
      answerOf(
        await sdk.client.fetch<SettingsAnswer>(pathOf(channel), {
          method: "POST",
          body: settings,
        })
      ),
    onSettled: () => client.invalidateQueries({ queryKey: listingsKeyOf(channel) }),
  })
}

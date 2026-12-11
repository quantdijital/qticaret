import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { responseFailure } from "@/lib/errors"
import { sdk } from "@/lib/sdk"
import { apiFetch } from "@/lib/connection"

/** What the marketplace was last told about a package (T-P7a). */
export type PushStep = "picking" | "invoiced" | "tracking"

export interface MarketplacePackage {
  id: string
  remote_package_id: string
  remote_status: string | null
  stage: string | null
  last_pushed_status: PushStep | null
  /** What is still to be told; null when nothing waits. */
  waiting: PushStep | null
  /** The marketplace's last refusal, its own sentence. */
  push_error: string | null
  /** Stopped until "Yeniden dene" (a refusal, or too many failures). */
  parked?: boolean
  fulfillment_mode: "marketplace_label" | "own_carrier"
  carrier_name: string | null
  cargo_tracking_number: string | null
  own_tracking_number: string | null
  invoice_number: string | null
  /** T-P7b: the document waiting to go (`link`/`file`), when it went, a PDF the shop gave. */
  invoice_doc?: "link" | "file" | null
  invoice_sent_at?: string | null
  invoice_file?: boolean
  label_ready: boolean
  ship_by_at: string | null
  /** T-P8: "Tedarik edilemedi" still possible (not past Picking, not invoiced). */
  cancellable?: boolean
  /** A cancel waits for the worker. */
  cancel_pending?: boolean
  cancel_error?: string | null
  lines?: MarketplacePackageLine[]
}

export interface MarketplacePackageLine {
  id: string
  line_item_id: string | null
  quantity: number
  cancelled_quantity: number
}

/** The marketplace's "unsupplied" reasons (the backend's `SELLER_CANCEL_REASONS`). */
export const SELLER_CANCEL_REASONS = [
  "out_of_stock",
  "defective",
  "price_error",
  "integration_error",
  "bulk_purchase",
  "force_majeure",
] as const
export type SellerCancelReason = (typeof SELLER_CANCEL_REASONS)[number]

export interface OrderMarketplace {
  channel: string
  fulfillment_mode: "marketplace_label" | "own_carrier"
  /** T-P7b: who invoices this order (abroad: elsewhere, whatever the setting). */
  invoice_by?: "ours" | "external"
  /** The documents the channel takes. */
  invoice_docs?: ("link" | "file")[]
  packages: MarketplacePackage[]
}

/** The largest PDF the server keeps (5 MB). */
export const MAX_INVOICE_PDF_BYTES = 5 * 1024 * 1024

const rootOf = (orderId: string) =>
  `/admin/orders/${encodeURIComponent(orderId)}/marketplace-packages`

const keyOf = (orderId: string) => ["orders", "marketplace-packages", orderId] as const

/** `GET /admin/orders/:id/marketplace-packages`: null for an order not from a marketplace. */
export const orderMarketplaceQuery = (orderId: string) =>
  queryOptions({
    queryKey: keyOf(orderId),
    queryFn: async () =>
      (await sdk.client.fetch<{ marketplace: OrderMarketplace | null }>(rootOf(orderId)))
        .marketplace,
  })

/** "Hazırlamaya başla": the packages' Picking, queued for the worker (202). */
export function useStartPicking(orderId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ queued: number }>(`${rootOf(orderId)}/picking`, { method: "POST" }),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(orderId) }),
  })
}

/** "Yeniden dene": the stopped steps due again (202). */
export function useRetryPackages(orderId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ queued: number }>(`${rootOf(orderId)}/retry`, { method: "POST" }),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(orderId) }),
  })
}

/** The invoice's number for the packages' Invoiced, queued for the worker (202). */
export function useSendInvoiceNumber(orderId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (invoiceNumber: string) =>
      sdk.client.fetch<{ queued: number }>(`${rootOf(orderId)}/invoice`, {
        method: "POST",
        body: { invoice_number: invoiceNumber },
      }),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(orderId) }),
  })
}

/** The PDF of an invoice made elsewhere, sent as it is (the SDK would send JSON); 202. */
export function useUploadMarketplaceInvoicePdf(orderId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      const response = await apiFetch(`${rootOf(orderId)}/invoice-file`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/pdf" },
        body: file,
      })
      if (!response.ok) {
        throw await responseFailure(response)
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(orderId) }),
  })
}

/** "Tedarik edilemedi": whole lines of one package, queued for the worker (202). */
export function useCancelMarketplaceLines(orderId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { package_id: string; line_ids: string[]; reason: SellerCancelReason }) =>
      sdk.client.fetch<{ lines: unknown }>(`${rootOf(orderId)}/cancel`, {
        method: "POST",
        body: input,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: keyOf(orderId) }),
  })
}

/** The same pattern the server checks (`INVOICE_NUMBER_PATTERN`). */
export const INVOICE_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_\-/]{0,49}$/

import { z } from "@medusajs/framework/zod"
import { isProviderError } from "../../errors"
import { pdfFilename } from "../../invoicing/filename"
import type { InvoiceDocument, LabelResult, PackageRef } from "../adapter"
import type { TrendyolApi } from "./client"
import type { TrendyolCredentials } from "./credentials"

/**
 * Trendyol's package writes (T-P7a; docs/entegrasyonlar/pazaryeri.md §3,
 * developers.trendyol.com "Paket statü bildirimi", "Kargo takip kodu
 * bildirme", "Ortak barkod"):
 *
 * - `PUT /order/sellers/{id}/shipment-packages/{packageId}` with the lines
 *   still shipping and `status` Picking, then Invoiced with
 *   `params.invoiceNumber` (Trendyol takes only Picking → Invoiced);
 * - `PUT …/shipment-packages/{packageId}/update-tracking-number` with the
 *   shop's own carrier's number (the carrier itself is the listing's
 *   `cargoCompanyId`, T-P3);
 * - `POST /sellers/{id}/common-label/{cargoTrackingNumber}` makes the
 *   agreed carrier's label, `GET` the same path reads it (ZPL).
 *
 * Assumed from the document and to be confirmed on a real account (F16,
 * docs/25): the answer of a status call is empty (or ignored) on success;
 * the tracking number call needs no carrier code of ours (the package's
 * carrier is the listing's); the common label's body (`format`,
 * `boxQuantity`) and its answer (`data[].label`, ZPL only); a repeated
 * Picking on a picked package is refused as a 400. The invoice calls
 * (T-P7b): the link body (`invoiceLink`, `shipmentPackageId`,
 * `invoiceDateTime` in epoch ms, `invoiceNumber`), the file call's
 * multipart field names (`file` and the same three), 409 for an invoice
 * already held, and whether a link must answer without a session (ours
 * does: `/marketplace-invoices/<token>`) are from the document (F16).
 */

const anything = z.unknown()

const labelSchema = z.object({
  data: z
    .array(
      z.object({
        label: z.string().max(200_000).nullish(),
        format: z.string().max(10).nullish(),
      })
    )
    .max(20)
    .nullish(),
})

const linesOf = (pkg: PackageRef) =>
  pkg.lines.map((line) => ({
    lineId: /^\d+$/.test(line.remoteLineId) ? Number(line.remoteLineId) : line.remoteLineId,
    quantity: line.quantity,
  }))

export function trendyolFulfillment(api: TrendyolApi, credentials: TrendyolCredentials) {
  const packagePath = (pkg: PackageRef, ...rest: string[]) => [
    "order",
    "sellers",
    credentials.sellerId,
    "shipment-packages",
    pkg.remotePackageId,
    ...rest,
  ]

  async function updateStatus(
    pkg: PackageRef,
    status: "Picking" | "Invoiced",
    params: Record<string, string>
  ): Promise<void> {
    if (pkg.lines.length === 0) {
      throw new Error("trendyol: a package status needs its shipping lines")
    }
    await api.request(credentials, "package_write", {
      method: "PUT",
      path: packagePath(pkg),
      json: { lines: linesOf(pkg), params, status },
      schema: anything,
    })
  }

  return {
    acknowledge: (pkg: PackageRef) => updateStatus(pkg, "Picking", {}),
    markInvoiced: (pkg: PackageRef, invoiceNumber: string) =>
      updateStatus(pkg, "Invoiced", { invoiceNumber }),
    setTracking: async (pkg: PackageRef, trackingNumber: string): Promise<void> => {
      await api.request(credentials, "package_write", {
        method: "PUT",
        path: packagePath(pkg, "update-tracking-number"),
        json: { trackingNumber },
        schema: anything,
      })
    },
    /**
     * The invoice (T-P7b): a link (`POST /sellers/{id}/seller-invoice-links`)
     * or the PDF (`POST /sellers/{id}/seller-invoice-file`, multipart). One
     * Trendyol already holds answers 409: sent, not failed.
     */
    sendInvoice: async (pkg: PackageRef, invoice: InvoiceDocument): Promise<void> => {
      const packageId = /^\d+$/.test(pkg.remotePackageId)
        ? Number(pkg.remotePackageId)
        : pkg.remotePackageId
      const at = invoice.issuedAt.getTime()
      try {
        if (invoice.url) {
          await api.request(credentials, "package_write", {
            method: "POST",
            path: ["sellers", credentials.sellerId, "seller-invoice-links"],
            json: {
              invoiceLink: invoice.url,
              shipmentPackageId: packageId,
              invoiceDateTime: at,
              invoiceNumber: invoice.number,
            },
            schema: anything,
          })
          return
        }
        if (!invoice.pdf) {
          throw new Error("trendyol: an invoice needs its link or its PDF")
        }
        await api.request(credentials, "package_write", {
          method: "POST",
          path: ["sellers", credentials.sellerId, "seller-invoice-file"],
          multipart: {
            fields: {
              shipmentPackageId: String(packageId),
              invoiceDateTime: String(at),
              invoiceNumber: invoice.number,
            },
            file: {
              field: "file",
              filename: pdfFilename(invoice.number, pkg.remotePackageId),
              contentType: "application/pdf",
              bytes: invoice.pdf,
            },
          },
          schema: anything,
        })
      } catch (error) {
        if (isProviderError(error) && error.providerCode === "http_409") {
          return
        }
        throw error
      }
    },
    /** Makes the agreed carrier's label and reads it back; null when Trendyol gives none. */
    label: async (trackingNumber: string): Promise<LabelResult | null> => {
      const path = ["sellers", credentials.sellerId, "common-label", trackingNumber]
      await api.request(credentials, "package_write", {
        method: "POST",
        path,
        json: { format: "ZPL", boxQuantity: 1 },
        schema: anything,
      })
      const body = await api.request(credentials, "package_write", {
        method: "GET",
        path,
        schema: labelSchema,
      })
      const first = body.data?.find((each) => typeof each.label === "string" && each.label !== "")
      return first?.label ? { format: "zpl", content: first.label } : null
    },
  }
}

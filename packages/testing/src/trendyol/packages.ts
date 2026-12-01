import type { FakeTrendyolOrders } from "./orders"

/**
 * The fake Trendyol's package writes (T-P7a, docs/entegrasyonlar/
 * pazaryeri.md §11 "paket güncelleme sırası"):
 *
 * - `PUT /order/sellers/{id}/shipment-packages/{packageId}`: Picking from
 *   Created only, Invoiced from Picking only and with
 *   `params.invoiceNumber`; anything else 400 (as Trendyol refuses a step
 *   out of order). The lines must name the package's lines.
 * - `PUT …/shipment-packages/{packageId}/update-tracking-number`.
 * - `POST`/`GET /sellers/{id}/common-label/{trackingNumber}`: a ZPL label
 *   for a package that has the number.
 *
 * Every accepted write is kept in `writes`, for a test to read.
 */

export interface FakePackageWrite {
  packageId: number
  kind: "status" | "tracking" | "label"
  status?: string
  invoiceNumber?: string
  trackingNumber?: string
}

const refusal = (key: string, message: string) => ({
  status: 400,
  body: { errors: [{ key, message }] },
})

export function packagesAnswer(
  orders: FakeTrendyolOrders,
  writes: FakePackageWrite[],
  method: string,
  path: string,
  body: unknown,
  sellerId: string
): { status: number; body: unknown } | undefined {
  const base = `/integration/order/sellers/${sellerId}/shipment-packages/`
  const label = new RegExp(`^/integration/sellers/${sellerId}/common-label/([^/]+)$`).exec(path)
  if (label) {
    const number = decodeURIComponent(label[1] ?? "")
    const pkg = orders.packages.find((each) => String(each.cargoTrackingNumber) === number)
    if (!pkg) {
      return { status: 404, body: { errors: [{ key: "label.not.found", message: "No package" }] } }
    }
    if (method === "POST") {
      writes.push({ packageId: pkg.id, kind: "label", trackingNumber: number })
      return { status: 200, body: {} }
    }
    if (method === "GET") {
      return { status: 200, body: { data: [{ label: `^XA^FD${number}^FS^XZ`, format: "ZPL" }] } }
    }
    return undefined
  }
  if (method !== "PUT" || !path.startsWith(base)) {
    return undefined
  }
  const [idText = "", action] = path.slice(base.length).split("/")
  const pkg = orders.packages.find((each) => String(each.id) === idText)
  if (!pkg) {
    return { status: 404, body: { errors: [{ key: "package.not.found", message: "No package" }] } }
  }
  const input = (body ?? {}) as {
    status?: string
    lines?: { lineId?: unknown; quantity?: unknown }[]
    params?: { invoiceNumber?: unknown }
    trackingNumber?: unknown
  }
  if (action === "update-tracking-number") {
    if (typeof input.trackingNumber !== "string" || input.trackingNumber === "") {
      return refusal("tracking.number.required", "trackingNumber is required")
    }
    pkg.cargoTrackingNumber = input.trackingNumber
    orders.touch(pkg.id)
    writes.push({ packageId: pkg.id, kind: "tracking", trackingNumber: input.trackingNumber })
    return { status: 200, body: {} }
  }
  if (action !== undefined) {
    return undefined
  }
  const known = new Set(pkg.lines.map((line) => line.id))
  if (
    !Array.isArray(input.lines) ||
    input.lines.length === 0 ||
    input.lines.some((line) => !known.has(Number(line.lineId)))
  ) {
    return refusal("package.lines.invalid", "Lines do not match the package")
  }
  const from = pkg.shipmentPackageStatus
  if (input.status === "Picking" && from === "Created") {
    orders.setStatus(pkg.id, "Picking")
    writes.push({ packageId: pkg.id, kind: "status", status: "Picking" })
    return { status: 200, body: {} }
  }
  const invoiceNumber = input.params?.invoiceNumber
  if (input.status === "Invoiced" && from === "Picking" && typeof invoiceNumber === "string") {
    orders.setStatus(pkg.id, "Invoiced")
    writes.push({ packageId: pkg.id, kind: "status", status: "Invoiced", invoiceNumber })
    return { status: 200, body: {} }
  }
  return refusal("package.status.invalid", `Cannot move ${from} to ${String(input.status)}`)
}

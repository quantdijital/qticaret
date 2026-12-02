import type { FakeTrendyolOrders } from "./orders"

/**
 * The fake Trendyol's invoice calls (T-P7b, docs/entegrasyonlar/
 * pazaryeri.md §5):
 *
 * - `POST /sellers/{id}/seller-invoice-links`: JSON `invoiceLink`,
 *   `shipmentPackageId`, `invoiceDateTime` (epoch ms), `invoiceNumber`.
 * - `POST /sellers/{id}/seller-invoice-file`: `multipart/form-data`, the
 *   PDF in `file`, the same three as text fields.
 *
 * A package that already holds an invoice answers 409, either call; an
 * unknown package 404; a missing field 400. Every accepted one is kept in
 * `writes`, the PDF's size and first bytes with it, for a test to read.
 */

export interface FakeInvoiceWrite {
  packageId: number
  kind: "link" | "file"
  invoiceNumber: string
  invoiceDateTime: number
  link?: string
  /** The file's bytes, its name and type as sent. */
  file?: { filename: string; contentType: string; bytes: Buffer }
}

interface Part {
  name: string
  filename?: string
  contentType?: string
  data: Buffer
}

/** A `multipart/form-data` body's parts; empty when it is not one. */
export function multipartParts(raw: Buffer, contentType: string | undefined): Part[] {
  const boundary = /boundary=([^;]+)/.exec(contentType ?? "")?.[1]?.replace(/^"|"$/g, "")
  if (!contentType?.startsWith("multipart/form-data") || !boundary) {
    return []
  }
  const parts: Part[] = []
  const delimiter = Buffer.from(`--${boundary}`)
  let at = raw.indexOf(delimiter)
  while (at !== -1) {
    const start = at + delimiter.length
    if (raw.subarray(start, start + 2).toString() === "--") {
      break
    }
    const next = raw.indexOf(delimiter, start)
    if (next === -1) {
      break
    }
    // Each part: CRLF, headers, a blank line, the data, CRLF before the next delimiter
    const part = raw.subarray(start + 2, next - 2)
    const split = part.indexOf("\r\n\r\n")
    const head = part.subarray(0, split).toString("utf8")
    const name = /name="([^"]*)"/.exec(head)?.[1]
    if (split !== -1 && name !== undefined) {
      const filename = /filename="([^"]*)"/.exec(head)?.[1]
      const type = /content-type:\s*([^\r\n]+)/i.exec(head)?.[1]
      parts.push({
        name,
        ...(filename === undefined ? {} : { filename }),
        ...(type === undefined ? {} : { contentType: type.trim() }),
        data: part.subarray(split + 4),
      })
    }
    at = next
  }
  return parts
}

const refusal = (status: number, key: string, message: string) => ({
  status,
  body: { errors: [{ key, message }] },
})

export function invoicesAnswer(
  orders: FakeTrendyolOrders,
  writes: FakeInvoiceWrite[],
  method: string,
  path: string,
  json: unknown,
  raw: Buffer,
  contentType: string | undefined,
  sellerId: string
): { status: number; body: unknown } | undefined {
  const match = new RegExp(`^/integration/sellers/${sellerId}/seller-invoice-(links|file)$`).exec(
    path
  )
  if (!match || method !== "POST") {
    return undefined
  }
  const kind = match[1] === "links" ? "link" : "file"
  let fields: Record<string, unknown>
  let file: FakeInvoiceWrite["file"]
  if (kind === "link") {
    fields = (json ?? {}) as Record<string, unknown>
  } else {
    const parts = multipartParts(raw, contentType)
    fields = Object.fromEntries(
      parts.filter((part) => part.filename === undefined).map((p) => [p.name, p.data.toString()])
    )
    const pdf = parts.find((part) => part.name === "file" && part.filename !== undefined)
    if (!pdf) {
      return refusal(400, "invoice.file.required", "file is required")
    }
    file = {
      filename: pdf.filename ?? "",
      contentType: pdf.contentType ?? "",
      bytes: Buffer.from(pdf.data),
    }
  }
  const packageId = Number(fields["shipmentPackageId"])
  const number = fields["invoiceNumber"]
  const at = Number(fields["invoiceDateTime"])
  const link = fields["invoiceLink"]
  if (
    !Number.isInteger(packageId) ||
    typeof number !== "string" ||
    number === "" ||
    !Number.isFinite(at) ||
    (kind === "link" && (typeof link !== "string" || !link.startsWith("https://")))
  ) {
    return refusal(400, "invoice.fields.invalid", "Invoice fields are missing")
  }
  if (!orders.packages.some((each) => each.id === packageId)) {
    return refusal(404, "package.not.found", "No package")
  }
  if (writes.some((write) => write.packageId === packageId)) {
    return refusal(409, "invoice.already.exists", "The package already has an invoice")
  }
  writes.push({
    packageId,
    kind,
    invoiceNumber: number,
    invoiceDateTime: at,
    ...(kind === "link" ? { link: link as string } : {}),
    ...(file ? { file } : {}),
  })
  return { status: 201, body: {} }
}

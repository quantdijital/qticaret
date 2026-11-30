import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { recordOpen } from "../../../workflows/email-metrics/record"

// The smallest transparent GIF (1×1)
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64")

/**
 * GET /email-track/open?t=… (docs/27 M5): a marketing e-mail's pixel.
 * Counted when the mark is ours; the same pixel either way, so an answer
 * tells nothing. Never cached: each load is a request.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  await recordOpen(req.scope, req.query["t"])
  res.setHeader("Content-Type", "image/gif")
  res.setHeader("Cache-Control", "no-store, private, max-age=0")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.status(200).send(PIXEL)
}

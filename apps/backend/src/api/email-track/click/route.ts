import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { recordClick } from "../../../workflows/email-metrics/record"
import { brandOf } from "../../../workflows/messaging/brand"
import { simplePage } from "../../http/simple-page"

/**
 * GET /email-track/click?t=…&u=… (docs/27 M5): a marketing e-mail's link.
 * Leads on only to the address its mark was signed for, the one the
 * message itself carried (no open redirect); anything else is refused.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const target = await recordClick(req.scope, req.query["t"], req.query["u"])
  if (!target) {
    const { shopName: shop } = await brandOf(req.scope)
    simplePage(res, 400, {
      shop,
      title: "Bağlantı geçersiz",
      body: "<p>Bu bağlantı tanınmadı.</p>",
    })
    return
  }
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.redirect(302, target)
}

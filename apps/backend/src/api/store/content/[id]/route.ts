import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storefrontLocale } from "../../../http/store-locale"
import { storeContentEntry } from "../read"

export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  // adr/0089: `?locale=en` serves the English row, or 404 when it is not served
  const locale = storefrontLocale(req)
  res.json({ entry: await storeContentEntry(req.scope, req.params["id"] ?? "", { locale }) })
}

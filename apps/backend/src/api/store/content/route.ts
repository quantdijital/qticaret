import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { storefrontLocale } from "../../http/store-locale"
import { storeContentList } from "./read"
import type { StoreGetContentType } from "./validators"

export async function GET(
  req: MedusaRequest<unknown, StoreGetContentType>,
  res: MedusaResponse
): Promise<void> {
  // adr/0089: `?locale=en` lists only the entries served in English
  res.json(await storeContentList(req.scope, req.validatedQuery, storefrontLocale(req)))
}

import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { localeSlugsOf } from "../../../../../../workflows/seo/locale-slugs/records"
import { slugOwner } from "./owner"

/** The record's slug in each language other than the default; null where it has no URL there. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse): Promise<void> {
  const owner = await slugOwner(req)
  res.json({ slugs: await localeSlugsOf(req.scope, owner) })
}

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readTrendyolMappings } from "../../../../../workflows/marketplace/reads"

/** `GET /admin/marketplaces/trendyol/mappings`: our categories mapped, each with what it still misses. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ mappings: await readTrendyolMappings(req.scope) })
}

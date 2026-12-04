import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { readSeoSummary } from "./read"

/**
 * The shop's SEO picture (docs/14 §5): its average product score, how
 * products spread over the grades, how many have a critical finding, and
 * the products that need the most work.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await readSeoSummary(req.scope))
}

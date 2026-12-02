import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { retryPackagePushes } from "../../../../../../workflows/marketplace/fulfillment-retry"

/**
 * `POST /admin/orders/:id/marketplace-packages/retry` ("Yeniden dene",
 * review D1): the order's stopped package steps are due again; the worker
 * sends them within two minutes. 202 with how many packages.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const queued = await retryPackagePushes(req.scope, req.params["id"] ?? "")
  res.status(202).json({ queued })
}

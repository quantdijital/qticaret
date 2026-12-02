import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { queueFromPanel } from "../../../../../../workflows/marketplace/fulfillment-queue"

/**
 * `POST /admin/orders/:id/marketplace-packages/picking` ("Hazırlamaya
 * başla", T-P7a): the packages' Picking is queued; the worker sends it
 * within two minutes (a marketplace call never runs in the panel's
 * request, adr/0092 §8). 202 with how many packages.
 */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const queued = await queueFromPanel(req.scope, req.params["id"] ?? "", "picking")
  res.status(202).json({ queued })
}

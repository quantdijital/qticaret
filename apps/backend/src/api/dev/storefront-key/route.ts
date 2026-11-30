import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { controlPlaneConfig } from "../../../lib/control-plane/config"
import {
  LOCAL_STOREFRONT_KEY_TITLE,
  defaultSalesChannelIdOf,
  ensurePublishableKey,
  publishableKeyTitled,
} from "../../../lib/storefront/publishable-key"
import { DEMO_PUBLISHABLE_KEY_TITLE } from "../../../scripts/seed/data"
import { assertDevelopment } from "../../http/dev-routes"

/**
 * GET /dev/storefront-key (adr/0046 §13): the demo store's publishable key,
 * so a developer's storefront runs without copying it by hand. A shop the
 * control plane set up on this machine has no demo: its own storefront
 * (started beside it, adr/0061 Ek 2026-11-29) gets the shop's "Vitrin" key
 * on its default sales channel, made on the first ask. A publishable key
 * is public by design; still, the route exists in development only and
 * answers 404 anywhere else.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  assertDevelopment()
  const demo = await publishableKeyTitled(req.scope, DEMO_PUBLISHABLE_KEY_TITLE)
  if (demo?.token) {
    res.json({ publishable_key: demo.token })
    return
  }
  const channel = controlPlaneConfig().managed ? await defaultSalesChannelIdOf(req.scope) : null
  if (!channel) {
    res.json({ publishable_key: null })
    return
  }
  const own = await ensurePublishableKey(req.scope, LOCAL_STOREFRONT_KEY_TITLE, channel)
  res.json({ publishable_key: own.token || null })
}

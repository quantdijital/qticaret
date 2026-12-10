import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { SHOP_CODE_PATTERN } from "@qticaret/types/control-plane"
import { ShopEntryPage } from "@/features/shop-entry/shop-entry-page"

// A link may fill the shop code in (`?code=`); anything else in it, an old `?no=` too, is dropped
const searchSchema = z.object({
  code: z.string().regex(SHOP_CODE_PATTERN).optional().catch(undefined),
})

/** The redirect page for shop owners (adr/0091 addendum 2026-12-02): public, no session asked. */
export const Route = createFileRoute("/shop-entry")({
  validateSearch: searchSchema,
  component: () => <ShopEntryPage />,
})

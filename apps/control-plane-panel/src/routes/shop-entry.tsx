import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { ShopEntryPage } from "@/features/shop-entry/shop-entry-page"

// The storefront's `/yonetim` shortcut fills the number in; anything else in it is dropped
const searchSchema = z.object({
  no: z
    .string()
    .regex(/^[1-9][0-9]{5,6}$/)
    .optional()
    .catch(undefined),
})

/** The panel entry for shop owners (owner decision 2026-11-29): public, no session asked. */
export const Route = createFileRoute("/shop-entry")({
  validateSearch: searchSchema,
  component: () => <ShopEntryPage />,
})

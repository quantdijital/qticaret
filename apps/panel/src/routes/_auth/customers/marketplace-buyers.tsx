import { createFileRoute } from "@tanstack/react-router"
import { MarketplaceBuyersPage } from "@/features/customers/pages/marketplace-buyers-page"

/** `/customers/marketplace-buyers`: a marketplace buyer's own KVKK request (D6). */
export const Route = createFileRoute("/_auth/customers/marketplace-buyers")({
  component: MarketplaceBuyersPage,
})

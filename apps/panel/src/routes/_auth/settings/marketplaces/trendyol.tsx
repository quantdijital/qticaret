import { createFileRoute } from "@tanstack/react-router"
import { MarketplacePage } from "@/features/marketplaces/pages/marketplace-page"

export const Route = createFileRoute("/_auth/settings/marketplaces/trendyol")({
  component: () => <MarketplacePage channel="trendyol" />,
})

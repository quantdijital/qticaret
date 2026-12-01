import { createFileRoute } from "@tanstack/react-router"
import { TrendyolPage } from "@/features/marketplaces/pages/trendyol-page"

export const Route = createFileRoute("/_auth/settings/marketplaces/trendyol")({
  component: TrendyolPage,
})

import { createFileRoute, redirect } from "@tanstack/react-router"
import { isMarketplaceChannel } from "@/features/marketplaces/channels"
import { ImportRoute } from "@/features/marketplaces/import/import-page"

export const Route = createFileRoute("/_auth/settings/marketplaces/$channel/import")({
  // `?stock=1` opens the stock review (the channel page's call to it)
  validateSearch: (search: Record<string, unknown>): { stock?: boolean } =>
    search["stock"] === true || search["stock"] === 1 || search["stock"] === "1"
      ? { stock: true }
      : {},
  // A channel we do not know opens the marketplaces' first page
  beforeLoad: ({ params }) => {
    if (!isMarketplaceChannel(params.channel)) {
      throw redirect({ to: "/settings/marketplaces/trendyol" })
    }
  },
  component: ImportRoute,
})

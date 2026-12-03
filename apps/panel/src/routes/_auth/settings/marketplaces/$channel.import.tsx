import { createFileRoute, redirect } from "@tanstack/react-router"
import { isMarketplaceChannel } from "@/features/marketplaces/channels"
import { ImportRoute } from "@/features/marketplaces/import/import-page"

export const Route = createFileRoute("/_auth/settings/marketplaces/$channel/import")({
  // A channel we do not know opens the marketplaces' first page
  beforeLoad: ({ params }) => {
    if (!isMarketplaceChannel(params.channel)) {
      throw redirect({ to: "/settings/marketplaces/trendyol" })
    }
  },
  component: ImportRoute,
})

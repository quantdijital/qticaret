import { createFileRoute, redirect } from "@tanstack/react-router"
import { SubscriptionPage } from "@/features/settings/pages/subscription-page"
import { purchasesAllowed } from "@/lib/connection"

// adr/0061 Ek C14: the package, limits and use, payment (read only); never in the
// app (App Store 3.1.1, Google Play Payments: purchases on the web panel only)
export const Route = createFileRoute("/_auth/settings/subscription")({
  beforeLoad: () => {
    if (!purchasesAllowed()) {
      throw redirect({ to: "/settings" })
    }
  },
  component: SubscriptionPage,
})

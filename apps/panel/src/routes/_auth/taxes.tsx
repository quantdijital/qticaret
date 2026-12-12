import { createFileRoute } from "@tanstack/react-router"
import { TaxesPage } from "@/features/taxes/pages/taxes-page"

// KDV oranları: a menu item under Satış, not a setting (the owner, 2026-12-12)
export const Route = createFileRoute("/_auth/taxes")({
  component: TaxesPage,
})

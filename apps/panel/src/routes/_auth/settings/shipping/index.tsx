import { createFileRoute, redirect } from "@tanstack/react-router"
import { settingsTabSearch } from "@/features/settings/tab-search"

// Kargo ve teslimat is a menu item under Satış now (the owner, 2026-12-12): the tab goes along
export const Route = createFileRoute("/_auth/settings/shipping/")({
  validateSearch: settingsTabSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/shipping", search })
  },
})

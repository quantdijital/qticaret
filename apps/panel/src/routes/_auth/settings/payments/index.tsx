import { createFileRoute } from "@tanstack/react-router"
import { movedPart } from "@/features/extensions/moved"
import { settingsTabSearch } from "@/features/settings/tab-search"

// The ways to pay are extensions now (2026-12-12): an old tab opens its entry or the category
export const Route = createFileRoute("/_auth/settings/payments/")({
  validateSearch: settingsTabSearch,
  beforeLoad: ({ search }) => {
    throw movedPart("payments", search.part, "payments")
  },
})

import { createFileRoute } from "@tanstack/react-router"
import { movedTo } from "@/features/extensions/moved"

// Meta and GA4 are extensions now (2026-12-12): old links open their Kurulum
export const Route = createFileRoute("/_auth/settings/marketing/$provider")({
  beforeLoad: ({ params }) => {
    throw movedTo(params.provider, "marketing")
  },
})

import { createFileRoute } from "@tanstack/react-router"
import { movedTo } from "@/features/extensions/moved"

// A payment method's page is its extension's now (2026-12-12): old links open its Kurulum
export const Route = createFileRoute("/_auth/settings/payments/$provider")({
  beforeLoad: ({ params }) => {
    throw movedTo(params.provider, "payments")
  },
})

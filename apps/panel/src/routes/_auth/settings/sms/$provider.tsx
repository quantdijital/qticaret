import { createFileRoute } from "@tanstack/react-router"
import { movedTo } from "@/features/extensions/moved"

// Netgsm is an extension now (2026-12-12): old links open its Kurulum
export const Route = createFileRoute("/_auth/settings/sms/$provider")({
  beforeLoad: ({ params }) => {
    throw movedTo(params.provider, "messaging")
  },
})

import { createFileRoute } from "@tanstack/react-router"
import { movedTo } from "@/features/extensions/moved"

// The accountant's package is an extension now (2026-12-12)
export const Route = createFileRoute("/_auth/settings/accounting")({
  beforeLoad: () => {
    throw movedTo("accounting_package", "invoicing")
  },
})

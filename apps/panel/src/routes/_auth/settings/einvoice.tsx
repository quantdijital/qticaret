import { createFileRoute, redirect } from "@tanstack/react-router"
import { movedPart } from "@/features/extensions/moved"
import { settingsTabSearch } from "@/features/settings/tab-search"

// The VAT rates are Satış > KDV oranları now (the owner, 2026-12-12)
export const Route = createFileRoute("/_auth/settings/einvoice")({
  validateSearch: settingsTabSearch,
  beforeLoad: ({ search }) => {
    // The carriers' invoice details live with the carriers (the owner, 2026-11-26)
    if (search.part === "carriers") {
      throw redirect({ to: "/shipping", search: { part: "carriers" } })
    }
    // The program and the accountant's package are extensions (2026-12-12)
    if (search.part === "program" || search.part === "accounting") {
      throw movedPart("einvoice", search.part, "invoicing")
    }
    throw redirect({ to: "/taxes" })
  },
})

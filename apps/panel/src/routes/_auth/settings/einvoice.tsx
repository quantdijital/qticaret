import { createFileRoute, redirect } from "@tanstack/react-router"
import { movedPart } from "@/features/extensions/moved"
import { settingsTabSearch } from "@/features/settings/tab-search"
import { EinvoicePage } from "@/features/settings/pages/einvoice-page"

export const Route = createFileRoute("/_auth/settings/einvoice")({
  validateSearch: settingsTabSearch,
  beforeLoad: ({ search }) => {
    // The carriers' invoice details live with the carriers now (the owner, 2026-11-26)
    if (search.part === "carriers") {
      throw redirect({ to: "/settings/shipping", search: { part: "carriers" } })
    }
    // The program and the accountant's package are extensions (2026-12-12); the VAT rates stay
    if (search.part === "program" || search.part === "accounting") {
      throw movedPart("einvoice", search.part, "invoicing")
    }
  },
  component: EinvoicePage,
})

import { createFileRoute } from "@tanstack/react-router"
import { supportSearch } from "@/features/support-desk/search"
import { SupportDeskPage } from "@/features/support-desk/support-page"

// adr/0061 Ek "Destek talepleri": the shop's requests to the platform (`?request=` opens one)
export const Route = createFileRoute("/_auth/settings/support")({
  validateSearch: supportSearch,
  component: SupportDeskPage,
})

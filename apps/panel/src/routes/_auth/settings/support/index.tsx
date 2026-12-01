import { createFileRoute, redirect } from "@tanstack/react-router"
import { supportSearch } from "@/features/support-desk/search"
import { SupportDeskPage } from "@/features/support-desk/support-page"

/**
 * adr/0061 Ek "Destek talepleri": the shop's requests to the platform. A
 * link of the old shape (`?request=`, the bell's before requests had pages
 * of their own) opens that request's page.
 */
export const Route = createFileRoute("/_auth/settings/support/")({
  validateSearch: supportSearch,
  beforeLoad: ({ search }) => {
    if (search.request) {
      throw redirect({
        to: "/settings/support/$id",
        params: { id: search.request },
        replace: true,
      })
    }
  },
  component: SupportDeskPage,
})

import { getRouteApi, useNavigate } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import type { SupportFilters } from "@/features/support/api"
import { RequestsCard } from "@/features/support/components/requests-card"

const route = getRouteApi("/_app/support/")

/**
 * Destek talepleri (adr/0061 Ek "Destek talepleri"): the shops' requests
 * in one inbox, by state, shop and category; the filters live in the
 * address. A row opens its thread.
 */
export function SupportPage() {
  const { t } = useTranslation()
  const search = route.useSearch()
  const navigate = useNavigate({ from: "/support/" })
  const filters: SupportFilters = {
    state: search.state,
    tenant: search.tenant,
    category: search.category,
    page: search.page - 1,
  }
  const change = (next: Partial<SupportFilters>) => {
    const merged = { ...filters, ...next }
    void navigate({
      search: {
        state: merged.state,
        tenant: merged.tenant,
        category: merged.category,
        page: merged.page + 1,
      },
    })
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("support.title")} description={t("support.text")} />
      <RequestsCard filters={filters} onChange={change} />
    </div>
  )
}

import { useState } from "react"
import type { SupportFilters } from "@/features/support/api"
import { RequestsCard } from "@/features/support/components/requests-card"

/** A shop's page, "Destek" tab: its own requests, every state by default. */
export function SupportTab({ tenantId }: { tenantId: string }) {
  const [filters, setFilters] = useState<SupportFilters>({
    state: "all",
    tenant: tenantId,
    page: 0,
  })
  return (
    <RequestsCard
      shopFixed
      filters={{ ...filters, tenant: tenantId }}
      onChange={(next) => {
        setFilters((prev) => ({ ...prev, ...next }))
      }}
    />
  )
}

import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { appearanceQuery } from "@/features/appearance/api"
import { AppearanceForm } from "@/features/appearance/components/appearance-form"
import { useMe } from "@/features/auth/api"
import { errorText } from "@/lib/errors"

/**
 * "Görünüm" (adr/0061 Ek 2026-12-10): the control plane's colours, menu,
 * logos and site icon. Every member sees it; the owner changes it (the API
 * decides again).
 */
export function AppearancePage() {
  const { t } = useTranslation()
  const me = useMe()
  const { data, error, refetch } = useQuery(appearanceQuery())
  if (data) {
    return <AppearanceForm saved={data.appearance} canEdit={me?.role === "owner"} />
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("appearance.title")} description={t("appearance.text")} />
      {error ? (
        <ErrorState
          text={errorText(t, error)}
          onRetry={() => {
            void refetch()
          }}
        />
      ) : (
        <LoadingRows />
      )}
    </div>
  )
}

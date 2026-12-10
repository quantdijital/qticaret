import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { Alert, AlertDescription, AlertTitle } from "@qticaret/admin-ui/ui/alert"
import { seoSettingsQuery } from "@/features/settings/api/seo"

/**
 * Meta's pixel is not loaded on a shop's fallback storefront address
 * (adr/0091 addendum, owner decision 2026-12-03): its `_fbp` cookie would
 * be shared with every other shop there. A shop with no main domain of its
 * own (SEO settings' `canonical_host` empty: "the platform's address is
 * used") is told so, calmly; the Conversions API still sends purchases.
 * Nothing while the settings load or cannot be read.
 */
export function MetaDomainNote() {
  const { t } = useTranslation()
  const seo = useQuery(seoSettingsQuery())
  if (!seo.data || seo.data.values.canonical_host) {
    return null
  }
  return (
    <Alert>
      <AlertTitle>{t("settings.marketing.conversions.meta.ownDomain.title")}</AlertTitle>
      <AlertDescription>
        {t("settings.marketing.conversions.meta.ownDomain.description")}
      </AlertDescription>
    </Alert>
  )
}

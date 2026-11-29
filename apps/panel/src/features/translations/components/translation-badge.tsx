import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { translationStatusQuery } from "@/features/translations/api"
import type { TranslationStatus, TranslationType } from "@/features/translations/api"

/** "İngilizce: 3/5 alan", green once the page exists in the language (slug included). */
export function TranslationStatusBadge({
  status,
  locale,
}: {
  status: TranslationStatus
  locale: string
}) {
  const { t } = useTranslation()
  const language = t(`translations.languageNames.${locale}`)
  return (
    <span
      title={
        status.missing.length > 0
          ? t("translations.badge.missing", {
              fields: status.missing.map((key) => t(`translations.fields.${key}`)).join(", "),
            })
          : undefined
      }
    >
      <StatusBadge tone={status.complete ? "success" : "warning"}>
        {status.complete
          ? t("translations.badge.complete", { language })
          : t("translations.badge.partial", {
              language,
              translated: status.translated,
              required: status.required,
            })}
      </StatusBadge>
    </span>
  )
}

/** A record's badge for each storefront language, read from the status endpoint. */
export function RecordTranslationBadges({
  type,
  id,
  locales,
}: {
  type: TranslationType
  id: string
  locales: readonly string[]
}) {
  return (
    <>
      {locales.map((locale) => (
        <OneBadge key={locale} type={type} id={id} locale={locale} />
      ))}
    </>
  )
}

function OneBadge({ type, id, locale }: { type: TranslationType; id: string; locale: string }) {
  const query = useQuery(translationStatusQuery(type, [id], locale))
  const status = query.data?.statuses[0]
  return status ? <TranslationStatusBadge status={status} locale={locale} /> : null
}

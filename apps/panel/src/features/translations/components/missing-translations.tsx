import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { FilterTabs } from "@qticaret/admin-ui/patterns/filter-tabs"
import { Pagination } from "@qticaret/admin-ui/patterns/pagination"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { EmptyState, ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@qticaret/admin-ui/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import type { StorefrontExtraLocale } from "@qticaret/types/locale"
import { SUMMARY_PAGE_SIZE, translationSummaryQuery } from "@/features/translations/api"
import type { MissingTranslation, TranslationType } from "@/features/translations/api"
import { useExtraLocales } from "@/features/translations/locales"
import { errorText } from "@/lib/errors"

const ALL = "all"
type TypeTab = TranslationType | typeof ALL

/** A record's edit screen in the language's form (`?lang=en`). */
function RecordLink({ record, locale }: { record: MissingTranslation; locale: string }) {
  const { t } = useTranslation()
  const params = { id: record.id }
  const search = { lang: locale as StorefrontExtraLocale }
  const label = t("translations.missing.open")
  const link = (() => {
    switch (record.entity_type) {
      case "product":
        return (
          <Link to="/products/$id" params={params} search={search}>
            {label}
          </Link>
        )
      case "category":
        return (
          <Link to="/categories/$id" params={params} search={search}>
            {label}
          </Link>
        )
      case "collection":
        return (
          <Link to="/collections/$id" params={params} search={search}>
            {label}
          </Link>
        )
      case "brand":
        return (
          <Link to="/brands/$id" params={params} search={search}>
            {label}
          </Link>
        )
      case "landing":
        return (
          <Link to="/content/landings/$id" params={params} search={search}>
            {label}
          </Link>
        )
      case "post":
      case "page":
        // A post's form; a content page opens in the theme editor (adr/0073), whose texts are C5's
        return (
          <Link to="/content/$id" params={params} search={search}>
            {label}
          </Link>
        )
    }
  })()
  return (
    <Button asChild variant="outline" size="sm">
      {link}
    </Button>
  )
}

/**
 * Settings › SEO › "Çeviriler" (docs/24 §3 C6, §5 row 3): per kind of
 * record how many exist in a storefront language, and the ones that do
 * not yet, each a link to its form in that language. The counts are the
 * backend's (`/admin/translations/summary`), measured as each badge is.
 */
export function MissingTranslations() {
  const { t } = useTranslation()
  const locales = useExtraLocales()
  const [chosen, setChosen] = useState<StorefrontExtraLocale | null>(null)
  const locale = chosen && locales.includes(chosen) ? chosen : (locales[0] ?? null)
  if (!locale) {
    return <EmptyState text={t("translations.missing.noLanguage")} />
  }
  return (
    <SectionCard
      title={t("translations.missing.title")}
      description={t("translations.missing.hint")}
      action={
        locales.length > 1 ? (
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            aria-label={t("translations.missing.language")}
            value={locale}
            onValueChange={(next) => {
              if (next) {
                setChosen(next as StorefrontExtraLocale)
              }
            }}
          >
            {locales.map((code) => (
              <ToggleGroupItem key={code} value={code} className="px-3 text-xs">
                {t(`translations.languageNames.${code}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : undefined
      }
    >
      <MissingList key={locale} locale={locale} />
    </SectionCard>
  )
}

function MissingList({ locale }: { locale: string }) {
  const { t } = useTranslation()
  const [type, setType] = useState<TypeTab>(ALL)
  const [page, setPage] = useState(1)
  // Every kind's counts (the tabs), and the chosen kind's page of records; the same query for "Tümü"
  const counts = useQuery(translationSummaryQuery(locale, undefined, 1))
  const query = useQuery(translationSummaryQuery(locale, type === ALL ? undefined : type, page))
  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  if (!query.data || !counts.data) {
    return <LoadingRows rows={5} />
  }
  const { records, count } = query.data
  const { types, truncated } = counts.data
  const total = types.reduce((sum, each) => sum + each.incomplete, 0)
  return (
    <div className="flex flex-col gap-4">
      <FilterTabs<TypeTab>
        label={t("translations.missing.type")}
        value={type}
        onChange={(next) => {
          setType(next)
          setPage(1)
        }}
        tabs={[
          { key: ALL, label: t("translations.missing.allTypes"), count: total },
          ...types.map((each) => ({
            key: each.entity_type,
            label: t(`translations.missing.types.${each.entity_type}`),
            count: each.incomplete,
          })),
        ]}
      />
      <ul className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
        {types.map((each) => (
          <li key={each.entity_type}>
            <span className="font-medium text-foreground">
              {t(`translations.missing.types.${each.entity_type}`)}
            </span>{" "}
            {t("translations.missing.typeCount", {
              incomplete: formatCount(each.incomplete),
              complete: formatCount(each.complete),
              total: formatCount(each.total),
            })}
          </li>
        ))}
      </ul>
      {truncated ? (
        <p className="text-xs text-warning-text">{t("translations.missing.truncated")}</p>
      ) : null}
      {records.length === 0 ? (
        <EmptyState text={t("translations.missing.empty")} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("translations.missing.record")}</TableHead>
              <TableHead>{t("translations.missing.type")}</TableHead>
              <TableHead>{t("translations.missing.progress")}</TableHead>
              <TableHead>{t("translations.missing.missingFields")}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.map((record) => (
              <TableRow key={`${record.entity_type}:${record.id}`}>
                <TableCell className="max-w-64 truncate font-medium">{record.label}</TableCell>
                <TableCell>{t(`translations.missing.types.${record.entity_type}`)}</TableCell>
                <TableCell>
                  <StatusBadge tone="warning">
                    {record.translated}/{record.required}
                  </StatusBadge>
                </TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {record.missing.length > 0
                    ? record.missing.map((key) => t(`translations.fields.${key}`)).join(", ")
                    : t("translations.missing.draft")}
                </TableCell>
                <TableCell className="text-right">
                  <RecordLink record={record} locale={locale} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pagination page={page} pageSize={SUMMARY_PAGE_SIZE} count={count} onPageChange={setPage} />
    </div>
  )
}

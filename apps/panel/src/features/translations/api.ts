import { keepPreviousData, queryOptions, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

/**
 * A record's texts in another storefront language (docs/24 §3 C6,
 * adr/0089): Medusa's own translation for its core entities, our language
 * rows (`?locale=en`) for ours, the SEO fields' language row and the slug.
 */

export const TRANSLATIONS_KEY = ["translations"] as const

/** The kinds of record the status endpoint measures; the SEO routes' names. */
export const TRANSLATION_TYPES = [
  "product",
  "category",
  "collection",
  "brand",
  "post",
  "page",
  "landing",
] as const
export type TranslationType = (typeof TRANSLATION_TYPES)[number]

export type ReviewState = "draft" | "pending_review" | "approved"

export interface TranslationStatus {
  id: string
  /** Required fields where the Turkish has them, the slug one of them. */
  required: number
  translated: number
  missing: string[]
  has_path: boolean
  complete: boolean
}

export const translationStatusQuery = (type: TranslationType, ids: string[], locale: string) =>
  queryOptions({
    queryKey: [...TRANSLATIONS_KEY, "status", type, locale, ids],
    queryFn: () =>
      sdk.client.fetch<{ statuses: TranslationStatus[] }>("/admin/translations/status", {
        query: { entity_type: type, ids: ids.join(","), locale },
      }),
    enabled: ids.length > 0,
  })

export interface TranslationTypeCount {
  entity_type: TranslationType
  total: number
  complete: number
  incomplete: number
}

export interface MissingTranslation extends TranslationStatus {
  entity_type: TranslationType
  label: string
}

export interface TranslationSummary {
  types: TranslationTypeCount[]
  /** A kind past the backend's scan cap: its counts cover its newest records only. */
  truncated?: boolean
  records: MissingTranslation[]
  count: number
}

export const SUMMARY_PAGE_SIZE = 20

export const translationSummaryQuery = (
  locale: string,
  type: TranslationType | undefined,
  page: number
) =>
  queryOptions({
    queryKey: [...TRANSLATIONS_KEY, "summary", locale, type ?? "all", page],
    queryFn: () =>
      sdk.client.fetch<TranslationSummary>("/admin/translations/summary", {
        query: {
          locale,
          ...(type ? { entity_type: type } : {}),
          offset: (page - 1) * SUMMARY_PAGE_SIZE,
          limit: SUMMARY_PAGE_SIZE,
        },
      }),
    placeholderData: keepPreviousData,
  })

/** Medusa's core entities with translations (docs/24 §2.1). */
export type CoreReference = "product" | "product_category" | "product_collection"

interface CoreTranslation {
  id: string
  translations: Record<string, unknown> | null
}

export const coreTranslationQuery = (reference: CoreReference, id: string, locale: string) =>
  queryOptions({
    queryKey: [...TRANSLATIONS_KEY, "core", reference, id, locale],
    queryFn: async () => {
      const { translations } = await sdk.client.fetch<{ translations: CoreTranslation[] }>(
        "/admin/translations",
        { query: { reference, reference_id: id, locale_code: locale } }
      )
      return translations[0] ?? null
    },
  })

/**
 * Writes the fields sent over the stored ones: a new row when there is
 * none, else the row with the fields merged (Medusa keeps one map).
 */
export async function saveCoreTranslation(
  reference: CoreReference,
  id: string,
  locale: string,
  stored: CoreTranslation | null,
  values: Record<string, unknown>
): Promise<void> {
  const translations = { ...(stored?.translations ?? {}), ...values }
  await sdk.client.fetch("/admin/translations/batch", {
    method: "POST",
    body: stored
      ? { update: [{ id: stored.id, translations }] }
      : { create: [{ reference, reference_id: id, locale_code: locale, translations }] },
  })
}

/** One of our records' language row (adr/0089 §6): its translated fields only. */
export interface RowTranslation {
  translation: Record<string, unknown>
  translation_status: ReviewState | null
}

export const rowTranslationQuery = (url: string, locale: string) =>
  queryOptions({
    queryKey: [...TRANSLATIONS_KEY, "row", url, locale],
    queryFn: () => sdk.client.fetch<RowTranslation>(url, { query: { locale } }),
  })

export const saveRowTranslation = (url: string, locale: string, body: Record<string, unknown>) =>
  sdk.client.fetch<RowTranslation>(url, { method: "POST", query: { locale }, body })

export const SEO_TRANSLATED_FIELDS = [
  "seo_title",
  "seo_description",
  "focus_keyword",
  "og_image_alt",
] as const

const seoUrl = (type: TranslationType, id: string) => `/admin/seo/${type}/${id}`

export const seoTranslationQuery = (type: TranslationType, id: string, locale: string) =>
  queryOptions({
    queryKey: [...TRANSLATIONS_KEY, "seo", type, id, locale],
    queryFn: () =>
      sdk.client.fetch<{ seo: Record<string, string | null> }>(seoUrl(type, id), {
        query: { locale },
      }),
  })

export const saveSeoTranslation = (
  type: TranslationType,
  id: string,
  locale: string,
  body: Record<string, unknown>
) => sdk.client.fetch(seoUrl(type, id), { method: "PUT", query: { locale }, body })

export interface LocaleSlug {
  slug: string
  url: string
}

export const localeSlugsQuery = (type: TranslationType, id: string) =>
  queryOptions({
    queryKey: [...TRANSLATIONS_KEY, "slugs", type, id],
    queryFn: () =>
      sdk.client.fetch<{ slugs: Record<string, LocaleSlug | null> }>(`${seoUrl(type, id)}/slugs`),
  })

export const saveLocaleSlug = (type: TranslationType, id: string, locale: string, slug: string) =>
  sdk.client.fetch(`${seoUrl(type, id)}/slugs/${locale}`, { method: "PUT", body: { slug } })

/** After a write, every translation read again: the badge, the list and the forms. */
export function useRefreshTranslations(): () => Promise<void> {
  const client = useQueryClient()
  return () => client.invalidateQueries({ queryKey: TRANSLATIONS_KEY })
}

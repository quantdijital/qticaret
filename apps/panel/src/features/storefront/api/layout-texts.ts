import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

/**
 * The design's texts in another storefront language (adr/0089 Ek C5,
 * `/admin/storefront-layout/texts?locale=en`): the design is one, in
 * Turkish; another language holds only its words, by section id and the
 * text's path inside the section (`slides.0.heading`).
 */

export type TextSlotKind = "text" | "doc" | "url"

/** A text of a section: where it is, what kind, whether a page needs it, its Turkish. */
export interface LayoutTextSlot {
  key: string
  kind: TextSlotKind
  required: boolean
  source: unknown
}

export type LayoutTextGroup =
  "header" | "home" | "footer" | "product" | "category" | "page" | "settings"

/** A part of the design with texts: a section, or the shared settings (`$settings`). */
export interface LayoutTextPart {
  key: string
  group: LayoutTextGroup
  page_id: string | null
  type: string | null
  slots: LayoutTextSlot[]
}

/** A language's texts: by section id, then by the text's path. */
export type LayoutTextMap = Record<string, Record<string, unknown>>

export interface AdminLayoutTexts {
  locale: string
  translation_status: "draft" | "pending_review" | "approved" | null
  published_at: string | null
  draft: LayoutTextMap
  published: LayoutTextMap
  parts: LayoutTextPart[]
}

/** The shared settings' key in the map; a section id never starts with `$`. */
export const SETTINGS_PART = "$settings"

const KEY = (locale: string) => ["storefront-layout-texts", locale] as const
const url = (locale: string) =>
  `/admin/storefront-layout/texts?locale=${encodeURIComponent(locale)}`

export const layoutTextsQuery = (locale: string) =>
  queryOptions({
    queryKey: KEY(locale),
    queryFn: async () => (await sdk.client.fetch<{ texts: AdminLayoutTexts }>(url(locale))).texts,
  })

/** The language's texts saved whole; the answer replaces the cache. */
export function useSaveLayoutTexts(locale: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (texts: LayoutTextMap) =>
      (
        await sdk.client.fetch<{ texts: AdminLayoutTexts }>(url(locale), {
          method: "POST",
          body: { texts },
        })
      ).texts,
    onSuccess: (saved) => {
      client.setQueryData(KEY(locale), saved)
    },
  })
}

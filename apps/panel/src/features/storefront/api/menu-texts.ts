import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { MenuLinkKind } from "@qticaret/types"
import { sdk } from "@/lib/sdk"
import type { MenuLocation } from "./menus"

/**
 * The menus' words in another storefront language (adr/0089 Ek C5):
 * `GET /admin/storefront-menus?locale=en` and
 * `POST /admin/storefront-menus/:id/texts?locale=en`. A link's words are
 * kept by what it opens (`key`), so they outlive the menu's own saves.
 */

export interface MenuTextLink {
  key: string
  kind: MenuLinkKind
  target: string | null
  /** The Turkish wording, else the record's or legal text's Turkish name. */
  source_label: string | null
  source_url: string | null
  needs_label: boolean
  needs_url: boolean
  label: string | null
  url: string | null
  /** A record without an address in the language: hidden there whatever its words. */
  no_path: boolean
  children: MenuTextLink[]
}

export interface MenuTexts {
  id: string
  title: string
  location: MenuLocation
  rank: number
  needs_title: boolean
  translation: { title: string | null; translation_status: string } | null
  missing: number
  links: MenuTextLink[]
}

/** One link's words as sent; a header link's children under it. */
export interface LinkWords {
  label?: string
  url?: string
  children?: Record<string, LinkWords>
}

export interface MenuWordsInput {
  title: string | null
  links: Record<string, LinkWords>
}

const KEY = (locale: string) => ["storefront-menu-texts", locale] as const
const query = (locale: string) => `?locale=${encodeURIComponent(locale)}`

export const menuTextsQuery = (locale: string) =>
  queryOptions({
    queryKey: KEY(locale),
    queryFn: async () =>
      (await sdk.client.fetch<{ texts: MenuTexts[] }>(`/admin/storefront-menus${query(locale)}`))
        .texts,
  })

/** A menu's words saved whole; the answer replaces that menu in the cache. */
export function useSaveMenuTexts(locale: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: MenuWordsInput }) =>
      (
        await sdk.client.fetch<{ texts: MenuTexts }>(
          `/admin/storefront-menus/${encodeURIComponent(id)}/texts${query(locale)}`,
          { method: "POST", body }
        )
      ).texts,
    onSuccess: (saved) => {
      client.setQueryData<MenuTexts[]>(KEY(locale), (menus) =>
        menus?.map((menu) => (menu.id === saved.id ? saved : menu))
      )
    },
  })
}

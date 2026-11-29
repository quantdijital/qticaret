import type { JSONContent } from "@tiptap/react"
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import { sdk } from "@/lib/sdk"

/** The shop's legal texts (F13.1, adr/0041 §1), in the order the panel lists them. */
export const LEGAL_KINDS = [
  "distance_sales",
  "pre_information",
  "return_policy",
  "shipping_policy",
  "cookie_policy",
  "privacy_notice",
  "membership",
] as const
export type LegalKind = (typeof LEGAL_KINDS)[number]

export const isLegalKind = (value: string): value is LegalKind =>
  (LEGAL_KINDS as readonly string[]).includes(value)

/** The contracts made with an order: they take an order's tokens too. */
export const ORDER_KINDS: ReadonlySet<LegalKind> = new Set(["distance_sales", "pre_information"])

export interface LegalVersion {
  id: string
  version: number
  title: string
  updated_at: string
  published_at: string | null
}

export interface LegalOverviewRow {
  kind: LegalKind
  published: LegalVersion | null
  draft: LegalVersion | null
}

export interface LegalDetail {
  kind: LegalKind
  published: (LegalVersion & { body: JSONContent }) | null
  draft: (LegalVersion & { body: JSONContent }) | null
  history: (LegalVersion & { status: "published" | "retired"; published_by: string | null })[]
}

const KEY = ["legal"] as const
const pathOf = (kind: LegalKind) => `/admin/legal-documents/${encodeURIComponent(kind)}`

export const legalOverviewQuery = () =>
  queryOptions({
    queryKey: KEY,
    queryFn: async () =>
      (await sdk.client.fetch<{ documents: LegalOverviewRow[] }>("/admin/legal-documents"))
        .documents,
  })

export const legalKindQuery = (kind: LegalKind) =>
  queryOptions({
    queryKey: [...KEY, kind],
    queryFn: async () => (await sdk.client.fetch<{ document: LegalDetail }>(pathOf(kind))).document,
  })

export const legalStarterQuery = (kind: LegalKind) =>
  queryOptions({
    queryKey: [...KEY, kind, "starter"],
    queryFn: () =>
      sdk.client.fetch<{ starter: { title: string; body: JSONContent }; tokens: string[] }>(
        `${pathOf(kind)}/starter`
      ),
    staleTime: Infinity,
  })

function useLegalMutation<T>(kind: LegalKind, run: (input: T) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  })
}

export const useSaveLegalDraft = (kind: LegalKind) =>
  useLegalMutation(kind, (body: { title: string; body: JSONContent }) =>
    sdk.client.fetch(`${pathOf(kind)}/draft`, { method: "POST", body })
  )

export const usePublishLegal = (kind: LegalKind) =>
  useLegalMutation(kind, () =>
    sdk.client.fetch(`${pathOf(kind)}/publish`, { method: "POST", body: {} })
  )

/** The draft dropped; the published text, if any, stays as it is. */
export const useDiscardLegalDraft = (kind: LegalKind) =>
  useLegalMutation(kind, () => sdk.client.fetch(`${pathOf(kind)}/draft`, { method: "DELETE" }))

/** Where a draft started again takes its text: the platform's starter, or the published text. */
export type DraftResetSource = "starter" | "published"

/** The draft started again (in place of the one there is): the starter, or a copy of the published text. */
export const useResetLegalDraft = (kind: LegalKind) =>
  useLegalMutation(kind, (source: DraftResetSource) =>
    sdk.client.fetch(`${pathOf(kind)}/draft/reset`, { method: "POST", body: { source } })
  )

/** The text as customers will read it; nothing is saved. */
export const usePreviewLegal = (kind: LegalKind) =>
  useMutation({
    mutationFn: async (body: JSONContent) =>
      (
        await sdk.client.fetch<{ html: string }>(`${pathOf(kind)}/preview`, {
          method: "POST",
          body: { body },
        })
      ).html,
  })

/** A language a legal text can be written in besides Turkish (docs/24 E1). */
export type LegalLocale = "en"

/** A language row's review state (adr/0089 §4): only an approved one is shown and accepted. */
export type LegalTranslationStatus = "draft" | "pending_review" | "approved"

/**
 * A kind in a language, as its tab reads it: the Turkish version in force
 * it translates, its row in the language, the language's text for an
 * earlier version (to start from), whether the platform has a starter.
 */
export interface LegalTranslation {
  kind: LegalKind
  locale: LegalLocale
  source: { id: string; version: number; title: string; published_at: string | null } | null
  translation: {
    id: string
    version: number
    title: string
    body: JSONContent
    translation_status: LegalTranslationStatus
    updated_at: string | null
    approved_at: string | null
  } | null
  previous: { version: number; title: string; body: JSONContent } | null
  has_starter: boolean
}

const translationPath = (kind: LegalKind, locale: LegalLocale) =>
  `${pathOf(kind)}/translations/${locale}`

export const legalTranslationQuery = (kind: LegalKind, locale: LegalLocale) =>
  queryOptions({
    queryKey: [...KEY, kind, "translation", locale],
    queryFn: async () =>
      (await sdk.client.fetch<{ translation: LegalTranslation }>(translationPath(kind, locale)))
        .translation,
  })

/** The platform's DRAFT starter in the language, marked for a lawyer to check. */
export const legalTranslationStarterQuery = (kind: LegalKind, locale: LegalLocale) =>
  queryOptions({
    queryKey: [...KEY, kind, "translation", locale, "starter"],
    queryFn: () =>
      sdk.client.fetch<{ starter: { title: string; body: JSONContent }; tokens: string[] }>(
        `${translationPath(kind, locale)}/starter`
      ),
    staleTime: Infinity,
  })

/** The language's text written; approved unless kept a draft (`translation_status: "draft"`). */
export const useSaveLegalTranslation = (kind: LegalKind, locale: LegalLocale) =>
  useLegalMutation(
    kind,
    (body: { title: string; body: JSONContent; translation_status?: "draft" | "approved" }) =>
      sdk.client.fetch(translationPath(kind, locale), { method: "POST", body })
  )

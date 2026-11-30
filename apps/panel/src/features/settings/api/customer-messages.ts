import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query"
import type { StorefrontExtraLocale } from "@qticaret/types/locale"
import { sdk } from "@/lib/sdk"
import type { DraftRender } from "@/features/bulk-messages/api/types"
import type { EmailDesign } from "@/features/bulk-messages/design/model"
import type { MessagePreview } from "./messaging"

/** What the shop may write in a customer message (adr/0036 Ek 2026-11-10), in the panel's order. */
export const TEXT_FIELDS = ["subject", "preheader", "heading", "intro", "sms"] as const
export type TextField = (typeof TEXT_FIELDS)[number]

export const MESSAGE_GROUPS = [
  "order",
  "shipping",
  "returns",
  "account",
  "stock",
  "marketing",
] as const
export type MessageGroup = (typeof MESSAGE_GROUPS)[number]

/** One customer message as the backend lists it. */
export interface CustomerMessage {
  name: string
  kind: "transactional" | "commercial"
  channels: ("email" | "sms")[]
  group: MessageGroup
  /** The language its words are in (docs/24 E3). */
  locale?: "tr" | StorefrontExtraLocale
  /** Turned on and off here, never (required), or with Pazarlama's cart reminders. */
  switch: "here" | "required" | "marketing"
  enabled: boolean
  /**
   * The `{belirteç}`s it offers: what each says in the preview and at its
   * longest (the SMS is counted with it), whether a send may leave it
   * empty, whether a person typed it (a letter outside the Turkish table
   * sends the SMS as UCS-2).
   */
  tokens: {
    name: string
    sample: string
    longest: string
    may_be_empty: boolean
    free_text: boolean
  }[]
  /** The platform's text, the shop's own (null: the platform's is used), the tokens it must keep. */
  fields: { field: TextField; default: string; text: string | null; required_tokens: string[] }[]
  /**
   * The e-mail's layout in blocks (docs/27 M3): its system blocks' parts and
   * the layout saved in this language (null: the classic one); null or
   * absent for a message whose layout is fixed.
   */
  body?: { parts: string[]; design: EmailDesign | null } | null
}

/** A save: a field left out keeps its value, null brings the platform's back. */
export type CustomerMessageInput = { enabled?: boolean } & Partial<Record<TextField, string | null>>

const LIST = "/admin/messaging/customer-messages"
const KEY = ["messaging", "customer-messages"] as const

/**
 * The language a message's words are written in (docs/24 E3): null is
 * Turkish, the source, which also holds the switch; another language's
 * words go to English orders' messages.
 */
export type MessageLocale = StorefrontExtraLocale | null

const localeQuery = (locale: MessageLocale) => (locale ? { query: { locale } } : {})

/** Every customer message, grouped by the backend, with the shop's words beside the platform's. */
export const customerMessagesQuery = (locale: MessageLocale = null) =>
  queryOptions({
    queryKey: [...KEY, locale ?? "tr"],
    queryFn: () => sdk.client.fetch<{ messages: CustomerMessage[] }>(LIST, localeQuery(locale)),
  })

/**
 * Saves a message's words and switch, or its words in another language
 * (no switch there); the list and its previews are read again.
 */
export function useSaveCustomerMessage(name: string, locale: MessageLocale = null) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ enabled, ...words }: CustomerMessageInput) =>
      sdk.client.fetch<{ customer_message: CustomerMessage }>(
        locale
          ? `${LIST}/${encodeURIComponent(name)}/translations/${locale}`
          : `${LIST}/${encodeURIComponent(name)}`,
        { method: "POST", body: locale || enabled === undefined ? words : { enabled, ...words } }
      ),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: KEY }),
        client.invalidateQueries({ queryKey: ["messaging", "templates", name] }),
      ])
    },
  })
}

/**
 * The message as it would read with these words, saved or not; nothing is
 * kept. Checked as a save checks it: an unknown `{belirteç}` is refused.
 */
export const draftPreviewQuery = (
  name: string,
  body: CustomerMessageInput,
  enabled: boolean,
  locale: MessageLocale = null
) =>
  queryOptions({
    queryKey: ["messaging", "templates", name, "draft", locale ?? "tr", body],
    queryFn: () =>
      sdk.client.fetch<MessagePreview>(
        `/admin/messaging/templates/${encodeURIComponent(name)}/preview`,
        { method: "POST", body, ...localeQuery(locale) }
      ),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  })

/**
 * Saves a message's e-mail layout in a language (docs/27 M3), or null to
 * bring the classic layout back; its words and switch stay. The list and
 * its previews are read again.
 */
export function useSaveMessageBody(name: string, locale: MessageLocale = null) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: EmailDesign | null) =>
      // `warnings`: hints after a save (`commercial_words`), the layout kept all the same
      sdk.client.fetch<{ customer_message: CustomerMessage; warnings?: string[] }>(
        `${LIST}/${encodeURIComponent(name)}/body`,
        { method: "POST", body: { body, ...(locale ? { locale } : {}) } }
      ),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: KEY }),
        client.invalidateQueries({ queryKey: ["messaging", "templates", name] }),
      ])
    },
  })
}

/** The block editor's live preview of a layout not yet saved, with the message's sample (docs/27 M3). */
export const bodyRenderQuery = (name: string, content: string) =>
  queryOptions({
    queryKey: [...KEY, "render", name, content],
    queryFn: ({ signal }) =>
      sdk.client.fetch<DraftRender>(`${LIST}/${encodeURIComponent(name)}/render`, {
        method: "POST",
        body: JSON.parse(content) as Record<string, unknown>,
        signal,
      }),
    staleTime: 60_000,
    retry: false,
    placeholderData: keepPreviousData,
  })

import type { JSONContent } from "@tiptap/react"
import { z } from "zod"
import { docText } from "@/features/content/doc-text"
import { unknownShopTokens } from "@/features/settings/shop-tokens"
import type {
  AudienceSource,
  BulkMessage,
  BulkMessageInput,
  CampaignTranslations,
} from "./api/types"
import { SMS_MAX_PARTS } from "./sms"
import {
  DESIGN_LIMITS,
  blockProblem,
  designHasContent,
  designLines,
  designProductCount,
  isDesign,
} from "./design/model"
import type { EmailDesign } from "./design/model"

/**
 * The bulk message editor's values and the body it sends: the backend's
 * `AdminUpdateCampaign` limits (name 100, subject 120, preview line 150,
 * text 800, 1 to 10 audience sources), its tokens (`{ad}` and the shop's
 * details) and at most four product cards. The server checks all again.
 */

const B = "bulkMessages.errors"

export const LIMITS = {
  name: 100,
  subject: 120,
  preheader: 150,
  sms: 800,
  sources: 10,
  productCards: 4,
} as const

/** The recipient's first name; any other `{name}` must be a shop detail. */
export const NAME_TOKEN = "ad"

export const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] }

/** The `{name}`s the server would refuse in a line. */
export const unknownTokens = (text: string): string[] =>
  unknownShopTokens(text).filter((name) => name !== NAME_TOKEN)

function walk(node: JSONContent, visit: (node: JSONContent) => void) {
  visit(node)
  node.content?.forEach((child) => {
    walk(child, visit)
  })
}

/** Each text node's words, a block's own run of text kept together. */
function docLines(doc: JSONContent): string[] {
  const lines: string[] = []
  walk(doc, (node) => {
    if (node.content?.some((child) => child.type === "text")) {
      lines.push(node.content.map((child) => child.text ?? "").join(""))
    }
  })
  return lines
}

export const unknownDocTokens = (doc: JSONContent): string[] => [
  ...new Set(docLines(doc).flatMap(unknownTokens)),
]

/** The different products the e-mail shows as cards. */
export function productCardCount(doc: JSONContent): number {
  const ids = new Set<string>()
  walk(doc, (node) => {
    const id: unknown = node.attrs?.["id"]
    if (node.type === "productCard" && typeof id === "string") {
      ids.add(id)
    }
  })
  return ids.size
}

const MEDIA = new Set(["image", "productCard", "categoryCard"])

const hasMedia = (node: JSONContent): boolean =>
  MEDIA.has(node.type ?? "") || (node.content ?? []).some(hasMedia)

/** No words, no picture, no card: what the editor holds before anything is written. */
export const isEmptyDoc = (doc: JSONContent | null | undefined): boolean =>
  !doc || (!hasMedia(doc) && docText(doc) === "")

/** An e-mail's body: the older content document or a block e-mail (docs/27 M3). */
export type Body = JSONContent | EmailDesign

/** Nothing written yet: an empty document, or blocks of structure alone. */
export const isEmptyBody = (body: Body | null | undefined): boolean =>
  isDesign(body) ? !designHasContent(body) : isEmptyDoc(body)

/** The unknown `{name}`s anywhere in the body. */
export function unknownBodyTokens(body: Body): string[] {
  if (!isDesign(body)) {
    return unknownDocTokens(body)
  }
  const { lines, docs } = designLines(body)
  return [...new Set([...lines.flatMap(unknownTokens), ...docs.flatMap(unknownDocTokens)])]
}

/** Whether the body shows more products than the server takes. */
export const tooManyProducts = (body: Body): boolean =>
  isDesign(body)
    ? designProductCount(body) > DESIGN_LIMITS.products
    : productCardCount(body) > LIMITS.productCards

/** The body's words as one line (the report's summary). */
export function bodyText(body: Body | null): string {
  if (!isDesign(body)) {
    return docText(body)
  }
  const { lines, docs } = designLines(body)
  return [...lines, ...docs.map(docText)].join(" ").replace(/\s+/g, " ").trim()
}

const sourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("segment"), id: z.string().min(1) }),
  z.object({ kind: z.literal("group"), id: z.string().min(1) }),
  z.object({ kind: z.literal("all_consented") }),
  z.object({ kind: z.literal("newsletter") }),
])

const line = (max: number) =>
  z
    .string()
    .max(max, `${B}.tooLong`)
    .refine((text) => unknownTokens(text).length === 0, `${B}.tokenUnknown`)

const bodySchema = () =>
  z
    .custom<Body>((value) => typeof value === "object" && value !== null)
    .refine((body) => unknownBodyTokens(body).length === 0, `${B}.tokenUnknown`)
    .refine((body) => !tooManyProducts(body), `${B}.tooManyProducts`)
    .refine(
      (body) => !isDesign(body) || body.blocks.every((block) => blockProblem(block) === null),
      `${B}.designIncomplete`
    )

/** What a recipient whose language the campaign lacks gets: nothing (the default) or the Turkish. */
export const UNTRANSLATED = ["skip", "source"] as const

/** The languages a campaign is written in: Turkish, its own fields, and English (docs/27 M3). */
export type CampaignLocale = "tr" | "en"

/**
 * `smsParts` counts a text as it would go in its language (its footer
 * added); none while the shop's details load, and the server counts it
 * on save anyway.
 */
export function editorSchema(smsParts?: (text: string, locale: CampaignLocale) => number | null) {
  const smsText = (locale: CampaignLocale) =>
    line(LIMITS.sms).refine((text) => {
      const parts = text.trim() === "" ? null : (smsParts?.(text, locale) ?? null)
      return parts === null || parts <= SMS_MAX_PARTS
    }, `${B}.smsTooLong`)
  return z.object({
    name: z.string().trim().min(1, `${B}.nameRequired`).max(LIMITS.name, `${B}.tooLong`),
    channel: z.enum(["email", "sms"]),
    audience: z
      .array(sourceSchema)
      .min(1, `${B}.audienceRequired`)
      .max(LIMITS.sources, `${B}.audienceTooMany`),
    subject: line(LIMITS.subject),
    preheader: line(LIMITS.preheader),
    body: bodySchema(),
    // docs/27 M3: the e-mail or text in English, checked as the Turkish is; empty is no translation
    translations: z.object({
      en: z.object({
        subject: line(LIMITS.subject),
        preheader: line(LIMITS.preheader),
        body: bodySchema(),
        sms: smsText("en"),
      }),
    }),
    untranslated: z.enum(UNTRANSLATED),
    sms_text: smsText("tr"),
  })
}

export type EditorValues = z.infer<ReturnType<typeof editorSchema>>

export const valuesOf = (campaign: BulkMessage): EditorValues => ({
  name: campaign.name,
  channel: campaign.channel,
  audience: campaign.audience,
  subject: campaign.subject ?? "",
  preheader: campaign.preheader ?? "",
  body: campaign.body ?? EMPTY_DOC,
  translations: {
    en: {
      subject: campaign.translations?.en?.subject ?? "",
      preheader: campaign.translations?.en?.preheader ?? "",
      body: campaign.translations?.en?.body ?? EMPTY_DOC,
      sms: campaign.translations?.en?.sms ?? "",
    },
  },
  // A campaign the server has not marked keeps the default: no Turkish in an English inbox
  untranslated: campaign.untranslated ?? "skip",
  sms_text: campaign.sms_text ?? "",
})

const orNull = (text: string): string | null => (text.trim() === "" ? null : text.trim())

/** The English as the server stores it: nothing written in it is no translation at all. */
export function translationsOf(
  values: Pick<EditorValues, "translations">
): CampaignTranslations | null {
  const en = values.translations.en
  const stored = {
    subject: orNull(en.subject),
    preheader: orNull(en.preheader),
    body: isEmptyBody(en.body) ? null : en.body,
    sms: orNull(en.sms),
  }
  return Object.values(stored).every((value) => value === null) ? null : { en: stored }
}

/** The e-mail's subject, preview line and body, or the text, in `locale`; the rest as typed. */
export const contentIn = (
  values: ContentFields & Pick<EditorValues, "translations">,
  locale: CampaignLocale
): ContentFields =>
  locale === "tr"
    ? values
    : {
        ...values,
        subject: values.translations.en.subject,
        preheader: values.translations.en.preheader,
        body: values.translations.en.body,
        sms_text: values.translations.en.sms,
      }

export type ContentFields = Pick<
  EditorValues,
  "channel" | "subject" | "preheader" | "body" | "sms_text"
>

/** What a send is made from (its channel and texts) as the server stores them. */
export const contentOf = (
  values: ContentFields
): Pick<BulkMessageInput, "channel" | "subject" | "preheader" | "body" | "sms_text"> => ({
  channel: values.channel,
  subject: orNull(values.subject),
  preheader: orNull(values.preheader),
  body: isEmptyBody(values.body) ? null : values.body,
  sms_text: orNull(values.sms_text),
})

/** One text for the stored content: equal for the same content, typed or saved. */
export const contentKey = (values: ContentFields): string => JSON.stringify(contentOf(values))

/** The body `POST /admin/bulk-messages/:id` takes: every field, an empty one as null. */
export const requestOf = (values: EditorValues): BulkMessageInput => ({
  name: values.name.trim(),
  audience: values.audience,
  ...contentOf(values),
  translations: translationsOf(values),
  untranslated: values.untranslated,
})

/** What the channel needs before a test or a send (the backend's `assertComplete`). */
export const missingContent = (
  values: Pick<EditorValues, "channel" | "subject" | "body" | "sms_text">
): ("subject" | "body" | "sms_text")[] =>
  values.channel === "sms"
    ? values.sms_text.trim() === ""
      ? ["sms_text"]
      : []
    : [
        ...(values.subject.trim() === "" ? (["subject"] as const) : []),
        ...(isEmptyBody(values.body) ? (["body"] as const) : []),
      ]

/** One source picked or dropped; two sources of the same kind and id never sit together. */
export function toggleSource(
  sources: readonly AudienceSource[],
  source: AudienceSource,
  on: boolean
): AudienceSource[] {
  const same = (other: AudienceSource) =>
    other.kind === source.kind &&
    ("id" in other ? other.id : null) === ("id" in source ? source.id : null)
  const rest = sources.filter((other) => !same(other))
  return on ? [...rest, source] : rest
}

export const hasSource = (sources: readonly AudienceSource[], source: AudienceSource): boolean =>
  toggleSource(sources, source, false).length !== sources.length

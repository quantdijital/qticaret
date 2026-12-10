import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { suggestionProblems } from "../../../../lib/ai/gate"
import { CHAT_TASK } from "../../../../lib/ai/registry/assistant-tasks"
import { titleProblems } from "../../../../lib/ai/chat/reply"
import { label, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import type { ActionContext, ActionPreview } from "../../../../lib/ai/chat/actions/types"
import type { CampaignSource } from "../../../../lib/campaigns/types"
import { CUSTOMER_SEGMENTS_MODULE } from "../../../../modules/customer-segments"
import type CustomerSegmentsModuleService from "../../../../modules/customer-segments/service"
import { docOf } from "./content-note"
import type { NamedRow } from "./records"

/**
 * `campaigns.create_draft`'s parts (adr/0093 Ek 2026-12-06): its params
 * and stored payload, the saved audiences by name, the words' gate, the
 * draft as the panel's create takes it, and its card.
 */

const PARAGRAPH_CHARS = 1_500
export const AUDIENCE_ID = /^(cseg|cusgroup)_[0-9A-Za-z]{10,60}$/
const LIST_TAKE = 500

export const Params = z
  .object({
    channel: z.enum(["email", "sms"]),
    name: z.string().trim().min(2).max(100),
    subject: z.string().trim().min(1).max(120).optional(),
    preheader: z.string().trim().min(1).max(150).optional(),
    paragraphs: z.array(z.string().trim().min(1).max(PARAGRAPH_CHARS)).min(1).max(20).optional(),
    sms_text: z.string().trim().min(1).max(800).optional(),
    audience: z.string().trim().min(1).max(100).optional(),
  })
  .strict()
export type Params = z.infer<typeof Params>

const Audience = z.object({
  kind: z.enum(["segment", "group"]),
  id: z.string(),
  name: z.string(),
})

export const Payload = z
  .object({
    channel: z.enum(["email", "sms"]),
    name: z.string(),
    subject: z.string().nullable(),
    preheader: z.string().nullable(),
    paragraphs: z.array(z.string()),
    sms_text: z.string().nullable(),
    audience: Audience.nullable(),
  })
  .strict()
export type Payload = z.infer<typeof Payload>

/** The saved audiences by name: segments, and the customer groups no segment stands behind. */
export async function audiencesOf(container: MedusaContainer): Promise<NamedRow[]> {
  const segments = await container
    .resolve<CustomerSegmentsModuleService>(CUSTOMER_SEGMENTS_MODULE)
    .listCustomerSegments({}, { take: LIST_TAKE, select: ["id", "name", "customer_group_id"] })
  const behind = new Set(segments.map((segment) => segment.customer_group_id))
  const groups = await container
    .resolve(Modules.CUSTOMER)
    .listCustomerGroups({}, { take: LIST_TAKE, select: ["id", "name"] })
  return [
    ...segments.map((segment) => ({ id: segment.id, label: segment.name, detail: "segment" })),
    ...groups
      .filter((group) => !behind.has(group.id))
      .map((group) => ({ id: group.id, label: group.name, detail: "group" })),
  ]
}

export const kindOf = (id: string): "segment" | "group" =>
  id.startsWith("cseg_") ? "segment" : "group"

/** The first problem of the draft's words; null when every part passes the chat's gate. */
export function campaignTextProblem(params: Params): string | null {
  const name = titleProblems(params.name)
  if (name.length > 0) {
    return `name: ${name.join(", ")}`
  }
  const parts: [string, string | undefined][] = [
    ["subject", params.subject],
    ["preheader", params.preheader],
    ["sms_text", params.sms_text],
    ...(params.paragraphs ?? []).map((text, at): [string, string] => [
      `paragraph ${String(at + 1)}`,
      text,
    ]),
  ]
  for (const [field, text] of parts) {
    const problems = text === undefined ? [] : suggestionProblems(CHAT_TASK, text)
    if (problems.length > 0) {
      return `${field}: ${problems.join(", ")}`
    }
  }
  return null
}

/** What its channel needs to be finished later: an e-mail's subject and body, a text's words. */
export function campaignMissing(
  params: Pick<Params, "channel" | "subject" | "paragraphs" | "sms_text">
) {
  if (params.channel === "sms") {
    return params.sms_text === undefined ? "sms_text" : null
  }
  return params.subject === undefined
    ? "subject"
    : params.paragraphs === undefined
      ? "paragraphs"
      : null
}

export const draftOf = (payload: Payload) => ({
  name: payload.name,
  channel: payload.channel,
  audience: (payload.audience === null
    ? []
    : [{ kind: payload.audience.kind, id: payload.audience.id }]) as CampaignSource[],
  subject: payload.channel === "email" ? payload.subject : null,
  preheader: payload.channel === "email" ? payload.preheader : null,
  body: payload.channel === "email" ? docOf(payload.paragraphs) : null,
  sms_text: payload.channel === "sms" ? payload.sms_text : null,
})

export function previewOf(payload: Payload, context: Pick<ActionContext, "locale">): ActionPreview {
  const { locale } = context
  const none = locale === "tr" ? "Seçilmedi" : "None"
  const email = payload.channel === "email"
  return {
    summary: sentence(
      {
        tr: "“{n}” {c} kampanyası taslak olarak oluşturulacak; gönderilmez.",
        en: "The {c} campaign “{n}” will be created as a draft; it is not sent.",
      },
      locale,
      { n: payload.name, c: email ? (locale === "tr" ? "e-posta" : "e-mail") : "SMS" }
    ),
    fields: [
      {
        label: label("channel", locale),
        value: email ? (locale === "tr" ? "E-posta" : "E-mail") : "SMS",
      },
      { label: label("name", locale), value: payload.name },
      ...(email && payload.subject !== null
        ? [{ label: label("subject", locale), value: payload.subject }]
        : []),
      ...(email && payload.preheader !== null
        ? [{ label: label("preheader", locale), value: payload.preheader }]
        : []),
      { label: label("audience", locale), value: payload.audience?.name ?? none },
      { label: label("status", locale), value: locale === "tr" ? "Taslak" : "Draft" },
    ],
    table: null,
    counts: { targets: 1, changed: 1, unchanged: 0, skipped: 0 },
    warnings: [
      warning("never_sent", locale),
      ...(payload.audience === null ? [warning("no_audience", locale)] : []),
    ],
    body: email ? payload.paragraphs.join("\n\n") : payload.sms_text,
    reversible: true,
    screen: "bulkMessages",
    target: null,
  }
}

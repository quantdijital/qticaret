import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { suggestionProblems } from "../../../../lib/ai/gate"
import { CHAT_TASK } from "../../../../lib/ai/registry/assistant-tasks"
import { titleProblems } from "../../../../lib/ai/chat/reply"
import { label, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { ActionContext, ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import type { CampaignSource } from "../../../../lib/campaigns/types"
import { CAMPAIGNS_MODULE } from "../../../../modules/campaigns"
import type CampaignsModuleService from "../../../../modules/campaigns/service"
import { CUSTOMER_SEGMENTS_MODULE } from "../../../../modules/customer-segments"
import type CustomerSegmentsModuleService from "../../../../modules/customer-segments/service"
import { MARKETING_CAMPAIGNS } from "../../../../modules/platform-settings/features"
import { checkContent, utmCodeOf } from "../../../campaigns/content"
import { createCampaignWorkflow, deleteCampaignWorkflow } from "../../../campaigns/save"
import { docOf } from "./content-note"
import { auditRecord, pickNamed } from "./records"
import type { NamedRow } from "./records"

/**
 * `campaigns.create_draft` (adr/0093 Ek 2026-12-06): a bulk e-mail or SMS
 * written as a DRAFT through the panel's own create (`createCampaignWorkflow`,
 * its token, card and SMS length checks). Never sent nor scheduled: that is
 * the bulk messages screen's alone, with its own permission and the
 * person proving themselves again (adr/0050). Its audience is one saved
 * segment or customer group, by its id or exact name, or none; no
 * customer is read, nor counted. Undo deletes it while it is still the
 * untouched draft it made, as `promotions.create_code` does.
 */

const PARAGRAPH_CHARS = 1_500
const AUDIENCE_ID = /^(cseg|cusgroup)_[0-9A-Za-z]{10,60}$/
const LIST_TAKE = 500

const Params = z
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
type Params = z.infer<typeof Params>

const Audience = z.object({
  kind: z.enum(["segment", "group"]),
  id: z.string(),
  name: z.string(),
})

const Payload = z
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
type Payload = z.infer<typeof Payload>

/** The saved audiences by name: segments, and the customer groups no segment stands behind. */
async function audiencesOf(container: MedusaContainer): Promise<NamedRow[]> {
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

const kindOf = (id: string): "segment" | "group" => (id.startsWith("cseg_") ? "segment" : "group")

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

const draftOf = (payload: Payload) => ({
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

const campaigns = (container: MedusaContainer) =>
  container.resolve<CampaignsModuleService>(CAMPAIGNS_MODULE)

const iso = (at: Date | string) => new Date(at).toISOString()

export const createCampaignDraftAction: ActionKindDef<Params> = {
  kind: "campaigns.create_draft",
  params: Params,
  permission: ["POST", "/admin/bulk-messages"],
  flag: MARKETING_CAMPAIGNS,
  undoable: true,
  async propose(context, params) {
    const problem = campaignTextProblem(params)
    if (problem !== null) {
      return {
        ok: false,
        error: "text_refused",
        hint: `${problem}. Rewrite it in plain words: no links, markup or contact details.`,
      }
    }
    const missing = campaignMissing(params)
    if (missing !== null) {
      return {
        ok: false,
        error: "content_missing",
        hint: `An ${params.channel} draft needs ${missing}; write it.`,
      }
    }
    let audience: Payload["audience"] = null
    if (params.audience !== undefined) {
      const picked = pickNamed(
        await audiencesOf(context.container),
        params.audience,
        "segment",
        AUDIENCE_ID
      )
      if (!picked.ok) {
        return {
          ...picked,
          ...(picked.choices === undefined
            ? {}
            : {
                choices: picked.choices.map((choice) => ({
                  ...choice,
                  type:
                    kindOf(choice.id) === "segment"
                      ? ("segment" as const)
                      : ("customer_group" as const),
                  detail: "",
                })),
              }),
          hint: `${picked.hint} Or leave the audience out: the person picks it in the draft.`,
        }
      }
      audience = { kind: kindOf(picked.row.id), id: picked.row.id, name: picked.row.label }
    }
    const payload: Payload = {
      channel: params.channel,
      name: params.name,
      subject: params.subject ?? null,
      preheader: params.preheader ?? null,
      paragraphs: params.paragraphs ?? [],
      sms_text: params.sms_text ?? null,
      audience,
    }
    try {
      // The panel's own checks on it now (tokens, an SMS's parts), so the card can be made
      await checkContent(context.container, draftOf(payload), utmCodeOf(payload.name))
    } catch (error) {
      return {
        ok: false,
        error: "campaign_refused",
        hint: `${(error as { message?: string }).message ?? "invalid"}: shorten the text or drop unknown {tokens}.`,
      }
    }
    return { ok: true, proposal: { payload, preview: previewOf(payload, context) } }
  },
  async execute(context, stored) {
    const payload = Payload.parse(stored)
    // The audience gone since the card: nothing is made
    if (
      payload.audience !== null &&
      !(await audiencesOf(context.container)).some((row) => row.id === payload.audience?.id)
    ) {
      return STALE
    }
    const { result } = await createCampaignWorkflow(context.container).run({
      input: { ...draftOf(payload), created_by: context.user_id },
    })
    const made = await campaigns(context.container).retrieveBulkMessage(result.id)
    const undo = { id: result.id, updated_at: iso(made.updated_at) }
    // Kept at once: a run cut short after this still offers to delete the draft
    await context.progress?.(undo)
    await auditRecord(
      context,
      "campaigns.create_draft",
      { type: "bulk_message", id: result.id },
      {
        channel: payload.channel,
        audience: payload.audience?.id ?? null,
      }
    )
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        {
          tr: "“{n}” kampanya taslağı oluşturuldu; gönderilmedi.",
          en: "The campaign draft “{n}” was created; nothing was sent.",
        },
        context.locale,
        { n: payload.name }
      ),
      undo,
      target: { type: "campaign", id: result.id },
    }
  },
  async undo(context, _payload, undo) {
    const id = z.string().parse(undo["id"])
    const at = z.string().parse(undo["updated_at"])
    const [row] = await campaigns(context.container).listBulkMessages({ id }, { take: 1 })
    // Only the untouched draft it made: one edited, scheduled or sent stays
    if (row?.status !== "draft" || iso(row.updated_at) !== at) {
      return {
        changed: 0,
        failed: 1,
        text: sentence(
          {
            tr: "Taslak o arada değişti ya da artık taslak değil; silinmedi.",
            en: "The draft changed meanwhile or is no longer a draft; not deleted.",
          },
          context.locale,
          {}
        ),
      }
    }
    await deleteCampaignWorkflow(context.container).run({ input: { id } })
    await auditRecord(context, "campaigns.create_draft.undo", { type: "bulk_message", id }, {})
    return {
      changed: 1,
      failed: 0,
      text: sentence(
        { tr: "Kampanya taslağı silindi.", en: "The campaign draft was deleted." },
        context.locale,
        {}
      ),
    }
  },
}

function previewOf(payload: Payload, context: Pick<ActionContext, "locale">) {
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

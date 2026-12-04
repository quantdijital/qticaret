import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "@medusajs/framework/zod"
import { sentence } from "../../../../lib/ai/chat/actions/texts"
import { STALE } from "../../../../lib/ai/chat/actions/types"
import type { ActionKindDef } from "../../../../lib/ai/chat/actions/types"
import { CAMPAIGNS_MODULE } from "../../../../modules/campaigns"
import type CampaignsModuleService from "../../../../modules/campaigns/service"
import { MARKETING_CAMPAIGNS } from "../../../../modules/platform-settings/features"
import { checkContent, utmCodeOf } from "../../../campaigns/content"
import { createCampaignWorkflow, deleteCampaignWorkflow } from "../../../campaigns/save"
import {
  AUDIENCE_ID,
  Params,
  Payload,
  audiencesOf,
  campaignMissing,
  campaignTextProblem,
  draftOf,
  kindOf,
  previewOf,
} from "./campaign-parts"
import { auditRecord, pickNamed } from "./records"

export { campaignMissing, campaignTextProblem } from "./campaign-parts"

/**
 * `campaigns.create_draft` (adr/0093 Ek 2026-12-06): a bulk e-mail or SMS
 * written as a DRAFT through the panel's own create (`createCampaignWorkflow`,
 * its token, card and SMS length checks). Never sent nor scheduled: that is
 * the bulk messages screen's alone, with its own permission and the
 * person proving themselves again (adr/0050). Its audience is one saved
 * segment or customer group, by its id or exact name, or none; no
 * customer is read, nor counted. Undo deletes it while it is still the
 * untouched draft it made, as `promotions.create_code` does. Its parts:
 * `campaign-parts.ts`.
 */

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

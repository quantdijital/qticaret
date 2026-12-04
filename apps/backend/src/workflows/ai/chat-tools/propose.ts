import { generateEntityId } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { errorSummary, logger } from "../../../lib/logging"
import {
  ACTION_TTL_MS,
  MAX_PREVIEW_ROWS,
  MAX_PROPOSALS_PER_TURN,
} from "../../../lib/ai/chat/actions/types"
import type { ActionKind, ProposeResult } from "../../../lib/ai/chat/actions/types"
import type { ToolOutput } from "../../../lib/ai/assistant/tools"
import type { ChatTool } from "../../../lib/ai/chat/tools/types"
import {
  ACTION_DEFS,
  ACTION_SCHEDULES,
  REFUSED_KINDS,
  actionDefOf,
  kindFlagOn,
  kindPlanRefusal,
  mayRun,
} from "../chat-actions/registry"
import { choiceForModel, offerChoices } from "../../../lib/ai/chat/actions/choices"
import { plannedTimes } from "../../../lib/ai/chat/actions/schedule"

/**
 * `propose_action` (adr/0093 Ek 2026-12-04): the model asks for a change;
 * the server checks it, works out its exact effect and keeps it as a card
 * the person approves or not. NOTHING IS WRITTEN HERE: a kind's `execute`
 * runs only from the confirm route, on the payload kept now. A kind the
 * chat never prepares (deleting, refunds, sending to customers…) is
 * answered with where the person does it themselves.
 */

const fail = (error: string, detail: Record<string, unknown> = {}): ToolOutput => ({
  model: { error, ...detail },
  ui: null,
  screens: [],
})

const KINDS = Object.keys(ACTION_DEFS) as ActionKind[]

const Input = z
  .object({
    kind: z
      .string()
      .min(1)
      .max(60)
      .describe(`One of: ${KINDS.join(", ")}.`),
    params: z
      .record(z.string(), z.unknown())
      .describe("The kind's parameters (see the description)."),
    run_at: z
      .string()
      .max(40)
      .optional()
      .describe(
        'When it runs once approved, the shop\'s wall clock "YYYY-MM-DDTHH:mm"; leave out to run on approval.'
      ),
    revert_at: z
      .string()
      .max(40)
      .optional()
      .describe(
        'When it is put back by itself (prices, publishing status), "YYYY-MM-DDTHH:mm"; after run_at.'
      ),
  })
  .strict()

const DESCRIPTION = [
  "Prepare a change to the shop for the person to approve. Nothing changes until they click Approve on the card the server shows; never say it is done.",
  "Kinds and params:",
  "- products.update_prices: { target, change: { mode: percent|amount|set, value }, rounding?: none|whole|90|99 }",
  "- products.update_stock: { target, mode: set|adjust, value: integer }",
  "- products.set_status: { target, status: published|draft }",
  "- products.update_fields: { products: [{ product_id, title?, seo_title?, seo_description? }] } (at most 20; you write the new text)",
  "- products.assign: { target, operation: add|remove|set, category? | tag? | brand? } (one of them, by name; brand with set, null takes it off)",
  "- promotions.create_code: { code, type: percentage|fixed, value, minimum_basket?, starts_on?, ends_on? (YYYY-MM-DD), usage_limit? } (made as a draft)",
  "- content.create_draft: { kind: post|page, title, paragraphs?: [text] (a post only), excerpt? } (made as a draft; you write a post's text; a page's text is written in the theme editor, so a page gets a title and excerpt only)",
  "- orders.add_note: { order_number, note } (internal team note)",
  "- seo.fill_missing: { entity_type: product|category|page, ids?: [id], fields?: [seo_title|seo_description] } (AI writes ONLY empty search texts after approval, costs credits; without ids the server picks up to 50 with empty ones; never write the texts yourself)",
  "- campaigns.create_draft: { channel: email|sms, name, subject?, preheader?, paragraphs? (email), sms_text? (sms), audience? (a saved segment's or customer group's name or id; leave out if unsure) } (a DRAFT only: never sent nor scheduled; you write the text)",
  "- menus.edit: { menu: main|top|<footer menu title or id>, ops: [{ op: add, link: { kind: category|collection|brand|page|post, name } | { kind: product, id } | { kind: system, target } | { kind: url, url }, label?, parent?, position? } | { op: rename, item, label } | { op: remove, item } | { op: move, item, position }] } (item: the link's label as shown or its id; live on approval)",
  "- content.update_draft: { kind: post|page, entry: title or id, title?, paragraphs?: [text] (a post only), excerpt? } (a DRAFT's text only; a page: its title and excerpt; never a published one; its address stays; for a new page use content.create_draft)",
  "target: { product_ids } from find_products, or filters { search?, category?, brand?, collection?, tag?, status?, stock? } by name, or { all: true } only when the person said every product. At most 200 products.",
  "One card a turn. Never use it for what the person did not ask.",
].join("\n")

export const proposeActionTool: ChatTool<z.infer<typeof Input>> = {
  id: "propose_action",
  kind: "write",
  // A read-only member writes nothing in the panel: the tool is not theirs
  roles: ["owner", "admin", "operations"],
  description: DESCRIPTION,
  input: Input,
  run: async (context, input) => {
    if (Object.hasOwn(REFUSED_KINDS, input.kind)) {
      return fail("not_supported_by_design", {
        screen: REFUSED_KINDS[input.kind],
        hint: "The chat never does this. Tell the person they do it themselves on that screen; offer the screen.",
      })
    }
    const def = actionDefOf(input.kind)
    if (def === null) {
      return fail("unknown_kind", { kinds: KINDS })
    }
    if (context.turn.actions.length >= MAX_PROPOSALS_PER_TURN) {
      return fail("too_many_actions_this_turn", { hint: "One card a turn; answer now." })
    }
    if (!mayRun(context.role, def)) {
      return fail("not_allowed_for_role", {
        hint: "The person's role cannot do this in the panel either; say so.",
      })
    }
    if (!(await kindFlagOn(context.scope, def))) {
      return fail("feature_off", {
        hint: "This screen is off in the shop's package; say so, nothing can be prepared.",
      })
    }
    // The chat's routes are closed to a restricted shop already; asked here too so a card
    // the shop cannot run is never made (the run asks again: the status may change)
    const planRefusal = await kindPlanRefusal(context.scope, def)
    if (planRefusal !== null) {
      return fail("plan_restricted", {
        hint: "The shop's subscription is restricted, so this change is closed; say so and point to Settings > Subscription.",
      })
    }
    const times = plannedTimes(input, context.zone, ACTION_SCHEDULES[def.kind], new Date())
    if ("error" in times) {
      return fail(times.error, { hint: times.hint })
    }
    const params = def.params.safeParse(input.params)
    if (!params.success) {
      return fail("invalid_params", {
        issues: params.error.issues.slice(0, 6).map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      })
    }
    let made: ProposeResult
    try {
      made = await def.propose(
        {
          container: context.scope,
          role: context.role,
          locale: context.locale,
          user_id: context.user_id,
          action_id: null,
        },
        params.data
      )
    } catch (error) {
      // A shop rule that turns the change down (an unknown category, a flag off): the model's to say
      logger.warn({
        event: "ai.chat_action_propose_failed",
        kind: def.kind,
        err: errorSummary(error),
      })
      return fail("could_not_prepare", {
        hint: "Say it could not be prepared; suggest the screen.",
      })
    }
    if (!made.ok) {
      // Several records fit a name: offered to the person as choices, never picked here
      offerChoices(context.turn, made.choices ?? [])
      return fail(made.error, {
        ...(made.hint === undefined ? {} : { hint: made.hint }),
        ...(made.candidates === undefined ? {} : { candidates: made.candidates }),
        ...(made.choices === undefined ? {} : { candidates: made.choices.map(choiceForModel) }),
        ...(made.count === undefined ? {} : { count: made.count }),
      })
    }
    // A preview this wide (many variants) is neither kept nor shown: the person narrows it
    const rows = made.proposal.preview.table?.rows.length ?? 0
    if (rows > MAX_PREVIEW_ROWS) {
      return fail("too_many_rows", {
        count: rows,
        hint: `At most ${String(MAX_PREVIEW_ROWS)} rows (variants) in one action; narrow it down, or point to the bulk edit on the products screen.`,
      })
    }
    const id = generateEntityId(undefined, "aiact")
    const planned = times.run_at !== null || times.revert_at !== null
    context.turn.actions.push({
      id,
      kind: def.kind,
      locale: context.locale,
      payload: made.proposal.payload,
      // The zone its times are written in on the card, kept with them
      preview: planned ? { ...made.proposal.preview, zone: context.zone } : made.proposal.preview,
      expires_at: new Date(Date.now() + ACTION_TTL_MS),
      run_at: times.run_at,
      revert_at: times.revert_at,
    })
    const { preview } = made.proposal
    return {
      model: {
        prepared: def.kind,
        summary: preview.summary,
        counts: preview.counts,
        warnings: preview.warnings.map((each) => each.code),
        ...(times.run_at === null ? {} : { run_at: times.run_at.toISOString() }),
        ...(times.revert_at === null ? {} : { revert_at: times.revert_at.toISOString() }),
        hint: planned
          ? "The card is shown under your words with its times. Say in one sentence what it will do and when, once approved; do not say it is planned or done."
          : "The card is shown under your words. Say in one sentence what it will do once approved, mention any warning; do not say it is done.",
      },
      ui: null,
      screens: [],
    }
  },
}

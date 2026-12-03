import type { Choice, ChoiceType } from "../../../../lib/ai/chat/actions/choices"
import type { ActionContext } from "../../../../lib/ai/chat/actions/types"
import { errorSummary, logger } from "../../../../lib/logging"
import { AUDIT_LOG_MODULE } from "../../../../modules/audit-log"
import type AuditLogModuleService from "../../../../modules/audit-log/service"
import { fold } from "../ambiguity"

/**
 * What the kinds of adr/0093 Ek 2026-12-06 share: a record the model
 * named found by its id or its name (never guessed: a name that fits
 * several comes back with them as choices), and each record written
 * audited on its own as the assistant's, with the action's id.
 */

export interface NamedRow {
  id: string
  label: string
  /** What tells two of one name apart (a status, the menu it is in). */
  detail?: string
}

export type PickResult =
  | { ok: true; row: NamedRow }
  | { ok: false; error: string; hint: string; choices?: Choice[]; candidates?: string[] }

const MAX_CANDIDATES = 12

/**
 * The row an id or a name means among `rows`: the id as it is, else the
 * name letter case aside (exact first, then a part of it). Several fit:
 * `ambiguous` with each as a choice; none: `<type>_not_found` with the
 * names there are, so the model can ask with them.
 */
export function pickNamed(
  rows: readonly NamedRow[],
  wanted: string,
  type: ChoiceType,
  idPattern: RegExp
): PickResult {
  if (idPattern.test(wanted)) {
    const row = rows.find((each) => each.id === wanted)
    return row === undefined
      ? { ok: false, error: `${type}_not_found`, hint: `No ${type} has this id.` }
      : { ok: true, row }
  }
  const exact = rows.filter((row) => fold(row.label) === fold(wanted))
  const found =
    exact.length > 0 ? exact : rows.filter((row) => fold(row.label).includes(fold(wanted)))
  const [only] = found
  if (found.length === 1 && only !== undefined) {
    return { ok: true, row: only }
  }
  if (found.length === 0) {
    return {
      ok: false,
      error: `${type}_not_found`,
      hint: `No ${type} is named so; ask the person with the names there are.`,
      candidates: rows.slice(0, MAX_CANDIDATES).map((row) => row.label),
    }
  }
  return {
    ok: false,
    error: "ambiguous",
    hint: "Several records fit this name. Do not pick one: ask the person which one in one short sentence (they see the candidates as buttons); then use the chosen one's id.",
    choices: found.slice(0, 6).map((row) => ({
      type,
      id: row.id,
      name: row.label,
      detail: row.detail ?? "",
    })),
  }
}

/** One record written by an action, audited as the assistant's; a failing entry is logged, never undoes the write. */
export async function auditRecord(
  context: ActionContext,
  kind: string,
  resource: { type: string; id: string },
  changes: Record<string, unknown>
): Promise<void> {
  try {
    await context.container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
      kind: "mutation",
      action: "ai.chat_action_record",
      actor_type: "user",
      actor_id: context.user_id,
      resource_type: resource.type,
      resource_id: resource.id,
      changes: {
        via: "assistant",
        action_id: context.action_id,
        kind,
        ...changes,
        ...(context.scheduled === true ? { executed_by: "scheduler" } : {}),
      },
    })
  } catch (error) {
    logger.error({
      event: "audit.write_failed",
      resource: resource.type,
      err: errorSummary(error),
    })
  }
}

import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { MessageLocale } from "../../../lib/errors/messages"
import { logger } from "../../../lib/logging"
import { localeOf, subscribedOf } from "../../../lib/messaging/summary/recipients"
import { userOfSummaryToken } from "../../../lib/messaging/summary/token"
import type { StaffRole } from "../../../lib/staff/permissions"
import { AUDIT_LOG_MODULE } from "../../../modules/audit-log"
import type AuditLogModuleService from "../../../modules/audit-log/service"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import type { SummaryPrefRow } from "../../../modules/messaging/summary-prefs"
import { STAFF_ROLES_MODULE } from "../../../modules/staff-roles"
import type StaffRolesModuleService from "../../../modules/staff-roles/service"

type Container = Pick<MedusaContainer, "resolve">

/** A member's own summary setting as their profile shows it. */
export interface MySummaryPref {
  /** Whether they get it now: their word, else an owner's default. */
  subscribed: boolean
  /** Their own word; null while they never said (the role's default holds). */
  chosen: boolean | null
  locale: MessageLocale
}

export async function mySummaryPref(
  container: Container,
  userId: string,
  role: StaffRole
): Promise<MySummaryPref> {
  const row = (
    await container.resolve<MessagingModuleService>(MESSAGING_MODULE).summaryPrefsOf([userId])
  ).get(userId)
  return {
    subscribed: subscribedOf(role, row),
    chosen: row?.subscribed ?? null,
    locale: localeOf(row),
  }
}

interface SaveInput {
  user_id: string
  subscribed?: boolean
  locale?: MessageLocale
}

/** The member's word saved; undone to what it was. */
const saveSummaryPrefStep = createStep(
  "messaging-summary-pref-save",
  async (input: SaveInput, { container }) => {
    const messaging = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
    const before = (await messaging.summaryPrefsOf([input.user_id])).get(input.user_id) ?? null
    const values = {
      ...(input.subscribed === undefined ? {} : { subscribed: input.subscribed }),
      ...(input.locale === undefined ? {} : { locale: input.locale }),
    }
    const after = await messaging.saveSummaryPref(input.user_id, values)
    return new StepResponse(after, { user_id: input.user_id, before })
  },
  async (undo: { user_id: string; before: SummaryPrefRow | null } | undefined, { container }) => {
    if (!undo) {
      return
    }
    await container
      .resolve<MessagingModuleService>(MESSAGING_MODULE)
      .saveSummaryPref(undo.user_id, {
        subscribed: undo.before?.subscribed ?? null,
        locale: undo.before?.locale ?? "tr",
      })
  }
)

/**
 * A member's own summary setting (their profile): on or off and its
 * language. The route passes the caller's id; nobody sets another's.
 */
export const saveSummaryPrefWorkflow = createWorkflow(
  { name: "messaging-summary-pref", store: false },
  (input: WorkflowData<SaveInput>) => {
    const saved = saveSummaryPrefStep(input)
    return new WorkflowResponse(saved)
  }
)

/** The member a link names, when it is one of ours and they are still on the team. */
const memberOfLinkStep = createStep(
  "messaging-summary-off-member",
  async (token: string, { container }) => {
    const userId = userOfSummaryToken(token)
    if (!userId) {
      return new StepResponse(null)
    }
    const roles = await container
      .resolve<StaffRolesModuleService>(STAFF_ROLES_MODULE)
      .rolesOf([userId])
    return new StepResponse(roles.has(userId) ? userId : null)
  }
)

const turnOffStep = createStep(
  "messaging-summary-off",
  async (userId: string | null, { container }) => {
    if (!userId) {
      return new StepResponse(false)
    }
    await container
      .resolve<MessagingModuleService>(MESSAGING_MODULE)
      .saveSummaryPref(userId, { subscribed: false })
    // Who turned it off is whoever held the member's link: kept as such
    await container.resolve<AuditLogModuleService>(AUDIT_LOG_MODULE).record({
      kind: "mutation",
      action: "messaging.summary_off_by_link",
      actor_type: "link",
      actor_id: userId,
      resource_type: "staff_summary_pref",
      resource_id: userId,
      outcome: 200,
      changes: { subscribed: false },
    })
    // The member's id only: the link names nobody else and nothing more
    logger.info({ event: "messaging.summary_off_by_link", user_id: userId })
    return new StepResponse(true)
  }
)

/**
 * The summary e-mail's one-click way out: the signed link turns that
 * member's summary off and does nothing else. Again changes nothing; an
 * unknown or forged link, or a member no longer on the team, is refused
 * without saying which.
 */
export const summaryOffByLinkWorkflow = createWorkflow(
  { name: "messaging-summary-off-by-link", store: false },
  (input: WorkflowData<{ token: string }>) => {
    const member = memberOfLinkStep(transform({ input }, ({ input }) => input.token))
    return new WorkflowResponse(turnOffStep(member))
  }
)

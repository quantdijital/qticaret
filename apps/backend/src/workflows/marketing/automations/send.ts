import type { MedusaContainer } from "@medusajs/framework/types"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"
import { errorSummary, logger } from "../../../lib/logging"
import { RECIPIENT_GAP_MS } from "../../../lib/marketing-automations/rules"
import type { MessageTemplateName } from "../../../lib/messaging/templates"
import { MARKETING_AUTOMATIONS_MODULE } from "../../../modules/marketing-automations"
import type { AutomationKind } from "../../../modules/marketing-automations/models/automation-send"
import type MarketingAutomationsModuleService from "../../../modules/marketing-automations/service"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import type { AutomationSettings } from "../../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../../modules/platform-settings/service"
import { deliver } from "../../messaging/deliver"
import { activeWholesalers } from "../../wholesale/marketing"
import type { Candidate } from "./candidates"
import { candidatesOf } from "./candidates"
import { loadAutomationMessage } from "./loader"

type Container = Pick<MedusaContainer, "resolve">

/** Each automation's e-mail template. */
export const AUTOMATION_TEMPLATES: Readonly<Record<AutomationKind, MessageTemplateName>> = {
  welcome: "automation.welcome",
  review_request: "automation.review_request",
  winback: "automation.winback",
  price_drop: "automation.price_drop",
}

/**
 * What one candidate came to: deliver()'s outcome, or why it was not
 * tried (`capped`: the recipient had an automation e-mail in the last
 * day; `claimed`: another run has it; `wholesale`, `invalid_recipient`).
 */
export type CandidateOutcome = string

/**
 * Sends one candidate's e-mail once (docs/27 M4): a recipient who had an
 * automation e-mail within the gap waits (no claim: a later run may send
 * it); otherwise the key is claimed, the message loaded from the claim
 * and sent through deliver(), which checks suppression, consent, the
 * day's quota and (on the relay) the marketing credits. What it came to
 * settles the claim: a final outcome keeps it, the rest give it back. An
 * e-mail cannot be called back: when sending throws, the claim goes and
 * nothing else is left to undo.
 */
export async function sendCandidate(
  container: Container,
  candidate: Candidate,
  now: Date,
  wholesalers: ReadonlySet<string>
): Promise<CandidateOutcome> {
  if (candidate.customer_id && wholesalers.has(candidate.customer_id)) {
    return "wholesale"
  }
  const recipient = container
    .resolve<MessagingModuleService>(MESSAGING_MODULE)
    .recipientOf("email", candidate.email)
  if (!recipient) {
    return "invalid_recipient"
  }
  const automations = container.resolve<MarketingAutomationsModuleService>(
    MARKETING_AUTOMATIONS_MODULE
  )
  if (await automations.sentToSince(recipient.hash, new Date(now.getTime() - RECIPIENT_GAP_MS))) {
    return "capped"
  }
  const claimed = await automations.claim({
    automation: candidate.automation,
    subject_key: candidate.subject_key,
    period_key: candidate.period_key,
    recipient_hash: recipient.hash,
    customer_id: candidate.customer_id,
    source_id: candidate.source_id,
    facts: candidate.facts,
  })
  if (!claimed) {
    return "claimed"
  }
  let outcome = "gone"
  try {
    const loaded = await loadAutomationMessage(container, claimed.id)
    if (loaded) {
      const template = AUTOMATION_TEMPLATES[candidate.automation]
      const outcomes = await deliver(container, {
        template,
        resource: { type: loaded.resourceType, id: claimed.id },
        recipients: loaded.recipients,
        receiverId: loaded.receiverId,
        vars: loaded.vars,
        ...(loaded.locale ? { locale: loaded.locale } : {}),
      })
      outcome = outcomes.email ?? "gone"
    }
  } catch (error) {
    await automations.deleteAutomationSends(claimed.id)
    throw error
  }
  await automations.settle(claimed.id, outcome)
  return outcome
}

/** Outcomes that stop the whole run: nothing more can go now (docs/27 §5.1 "beklemede"). */
const STOPS: readonly CandidateOutcome[] = ["no_credits", "over_quota", "channel_off"]

export interface AutomationRun {
  outcomes: Record<string, number>
  /** Why the run stopped early, when it did. */
  stopped: CandidateOutcome | null
}

/**
 * One automation's turn (docs/27 M4): its reasons now, at most `limit`
 * tried, one failure leaving the others to go. Credits spent, the day's
 * quota reached or the channel off stop the turn; the keys tried are
 * given back and a later run takes them up.
 */
export async function runAutomation(
  container: Container,
  automation: AutomationKind,
  limit: number,
  now: Date
): Promise<AutomationRun> {
  const settings = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("automations")) as unknown as AutomationSettings
  const candidates = (await candidatesOf(container, automation, settings, now)).slice(0, limit)
  const wholesalers =
    candidates.length > 0 ? (await activeWholesalers(container)).customerIds : new Set<string>()
  const outcomes: Record<string, number> = {}
  for (const candidate of candidates) {
    let outcome: CandidateOutcome
    try {
      outcome = await sendCandidate(container, candidate, now, wholesalers)
    } catch (error) {
      logger.warn({ event: "automations.send_failed", automation, err: errorSummary(error) })
      outcome = "error"
    }
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1
    if (STOPS.includes(outcome)) {
      return { outcomes, stopped: outcome }
    }
  }
  return { outcomes, stopped: null }
}

const runAutomationStep = createStep(
  "marketing-run-automation",
  async (input: { automation: AutomationKind; limit: number }, { container }) =>
    new StepResponse(await runAutomation(container, input.automation, input.limit, new Date()))
)

/** One automation's turn of sends (docs/27 M4). */
export const runAutomationWorkflow = createWorkflow(
  "marketing-run-automation",
  (input: { automation: AutomationKind; limit: number }) =>
    new WorkflowResponse(runAutomationStep(input))
)

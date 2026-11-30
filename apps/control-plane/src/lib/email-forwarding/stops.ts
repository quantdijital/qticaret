import type {
  EmailForwardAutoOffReason,
  EmailForwardStopReason,
} from "@qticaret/types/control-plane"

/**
 * A forward's bounce or complaint, as we act on it (PR #582 security
 * review O-1, O-2). The forwarding tenant has no suppression list of its
 * own at SES (`ensureTenant`): one shop's forwards or code e-mails must
 * not stop another shop's. So the stop is ours and per shop:
 *
 * - O-1: the shop's target at that address is stopped (`stopped_reason`)
 *   and goes back to `pending`; forwards to it stop until its owner types
 *   a new code. Another shop's target at the same address is untouched.
 * - O-2: the shop's complaints and permanent bounces are counted a day;
 *   at `FORWARD_AUTO_OFF_AT` its forwarding is turned off
 *   (`auto_off_reason`), so one shop cannot wear down the shared tenant's
 *   standing. Its owner may turn it on again (the count goes on).
 *
 * An SNS message delivered twice counts twice: the limits are low on
 * purpose and a repeat only turns forwarding off sooner.
 */

/** A day's complaints or permanent bounces that turn the shop's forwarding off. */
export const FORWARD_AUTO_OFF_AT: Readonly<Record<EmailForwardAutoOffReason, number>> = {
  complaints: 3,
  bounces: 10,
}

export const autoOffReasonOf = (reason: EmailForwardStopReason): EmailForwardAutoOffReason =>
  reason === "complaint" ? "complaints" : "bounces"

/** The counter's scope (`email_forward_counter`), next to `forwards` and `codes`. */
export const stopCounterScope = (reason: EmailForwardStopReason): string =>
  `stops:${autoOffReasonOf(reason)}`

export interface ForwardStopDeps {
  /** The shop's target at this address stopped; false when it has none. */
  stopTarget: (
    tenantId: string,
    address: string,
    reason: EmailForwardStopReason
  ) => Promise<boolean>
  /** One more of the shop's stops today, in one statement: the count after it. */
  countToday: (tenantId: string, scope: string, day: string) => Promise<number>
  /** The shop's forwarding turned off for this reason; false when it was off already. */
  turnOff: (tenantId: string, reason: EmailForwardAutoOffReason) => Promise<boolean>
}

export interface ForwardStopOutcome {
  stopped: boolean
  turnedOff: EmailForwardAutoOffReason | null
}

export async function applyForwardStop(
  deps: ForwardStopDeps,
  action: { tenantId: string; address: string; reason: EmailForwardStopReason },
  now: Date
): Promise<ForwardStopOutcome> {
  const stopped = await deps.stopTarget(action.tenantId, action.address, action.reason)
  const day = now.toISOString().slice(0, 10)
  const count = await deps.countToday(action.tenantId, stopCounterScope(action.reason), day)
  const reason = autoOffReasonOf(action.reason)
  if (count < FORWARD_AUTO_OFF_AT[reason]) {
    return { stopped, turnedOff: null }
  }
  return { stopped, turnedOff: (await deps.turnOff(action.tenantId, reason)) ? reason : null }
}

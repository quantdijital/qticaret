import type { RelaySender } from "./relay-sender"

/**
 * The relay's sender in the sender card's own shape (docs/27 M1), so the
 * panel shows it as it shows a Resend domain: the record's purpose in place
 * of Resend's record name, the status in the card's words. Paused is its
 * own: SES stopped the shop's sending and the platform looks at it.
 */
const STATUS = {
  verified: "verified",
  pending_dns: "pending",
  failed: "failure",
  paused: "paused",
} as const

export function relayDomainOf(sender: RelaySender, localPart: string) {
  return {
    name: sender.domain,
    local_part: localPart,
    status: STATUS[sender.status],
    records: sender.records.map((record) => ({
      record: record.purpose,
      name: record.name,
      type: record.type,
      value: record.value,
    })),
    checked_at: null,
    verified_at: null,
  }
}

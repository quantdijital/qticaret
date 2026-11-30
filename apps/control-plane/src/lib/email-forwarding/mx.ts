import { resolveMx } from "node:dns/promises"
import type { EmailDnsRecord, EmailForwardMxState } from "@qticaret/types/control-plane"

/**
 * The domain's MX, read from DNS (docs/27 §6.1, M6). Forwarding takes the
 * domain's mail: only a domain whose mail is not already somewhere else
 * (Google Workspace, Zoho, the host's own) may turn it on, or the shop's
 * real mailboxes would stop receiving. `ours`: SES's inbound endpoint is
 * the only MX; `missing`: none yet (the card shows the record to add);
 * `other`: any other host; `unknown`: DNS did not answer.
 */

export type MxResolver = (domain: string) => Promise<{ exchange: string; priority: number }[]>

const DNS_TIMEOUT_MS = 5_000

/** SES's inbound SMTP endpoint in the region. */
export const inboundEndpoint = (region: string): string => `inbound-smtp.${region}.amazonaws.com`

/** The MX record the shop adds to its domain for forwarding (the card's record list). */
export function inboundMxRecord(domain: string, region: string): EmailDnsRecord {
  return { type: "MX", name: domain, value: `10 ${inboundEndpoint(region)}`, purpose: "inbound_mx" }
}

const notFound = (error: unknown): boolean =>
  ["ENODATA", "ENOTFOUND"].includes((error as { code?: string } | null)?.code ?? "")

export async function readMxState(
  domain: string,
  region: string,
  resolver: MxResolver = resolveMx
): Promise<EmailForwardMxState> {
  let records: { exchange: string }[]
  try {
    records = await Promise.race([
      resolver(domain),
      new Promise<never>((_resolve, reject) => {
        setTimeout(() => {
          reject(new Error("dns timeout"))
        }, DNS_TIMEOUT_MS).unref()
      }),
    ])
  } catch (error) {
    return notFound(error) ? "missing" : "unknown"
  }
  const hosts = records
    .map((record) => record.exchange.trim().toLowerCase().replace(/\.$/, ""))
    .filter((host) => host !== "")
  if (hosts.length === 0) {
    return "missing"
  }
  const ours = inboundEndpoint(region)
  return hosts.every((host) => host === ours) ? "ours" : "other"
}

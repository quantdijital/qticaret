import { Resolver } from "node:dns/promises"
import type { MailboxMxState } from "@qticaret/types/control-plane"
import { DNS_FAKE_ENV } from "../domains/dns"

/**
 * The domain's MX, read from public DNS (docs/27 M7), as M6's forwarding
 * reads it: whose servers take the domain's mail decides what may be on.
 * `ours`: the mailbox provider's hosts alone; `forwarding`: Amazon SES's
 * inbound endpoint (the platform's free forwarding takes the mail, so
 * mailboxes cannot be turned on: the owner chooses one, docs/27 §6.1);
 * `missing`: none yet; `other`: another provider (Google, Zoho…: turning
 * mailboxes on is the owner's call, its card says what moves); `unknown`:
 * DNS did not answer.
 */

export type MxResolver = (domain: string) => Promise<string[]>

/** Asked directly, past the machine's resolver: the firewall lets the control plane
 * reach DNS on these alone (CONTROL_PLANE_RESOLVERS, infra/docker/firewall/docker-user.sh);
 * change them together. */
const PUBLIC_RESOLVERS = ["1.1.1.1", "8.8.8.8", "9.9.9.9"]
const QUERY_TIMEOUT_MS = 2_000
const TOTAL_TIMEOUT_MS = 5_000
const NO_RECORD = new Set(["ENODATA", "ENOTFOUND", "NOTFOUND", "ENONAME"])

/** SES's inbound SMTP endpoints, any region (M6's MX). */
const SES_INBOUND = /^inbound-smtp\.[a-z0-9-]+\.amazonaws\.com$/

const bare = (host: string): string => host.trim().toLowerCase().replace(/\.$/, "")

export function classifyMx(hosts: readonly string[], ours: readonly string[]): MailboxMxState {
  const clean = hosts.map(bare).filter((host) => host !== "")
  if (clean.length === 0) {
    return "missing"
  }
  if (clean.some((host) => SES_INBOUND.test(host))) {
    return "forwarding"
  }
  const mine = new Set(ours.map(bare))
  return clean.every((host) => mine.has(host)) ? "ours" : "other"
}

/** The HTTP tests' MX (NODE_ENV=test): `CP_DNS_FAKE`'s `{ "<domain>": { "mx": [...] } }`. */
function fakeResolver(): MxResolver | null {
  if (process.env["NODE_ENV"] !== "test" || !process.env[DNS_FAKE_ENV]) {
    return null
  }
  return (domain) =>
    Promise.resolve().then(() => {
      const all = JSON.parse(process.env[DNS_FAKE_ENV] ?? "{}") as Record<
        string,
        { mx?: string[]; fail?: boolean }
      >
      const found = Object.hasOwn(all, domain) ? all[domain] : undefined
      if (found?.fail) {
        throw Object.assign(new Error("ETIMEOUT"), { code: "ETIMEOUT" })
      }
      if (!found?.mx?.length) {
        throw Object.assign(new Error("ENODATA"), { code: "ENODATA" })
      }
      return found.mx
    })
}

export function defaultMxResolver(): MxResolver {
  const fake = fakeResolver()
  if (fake) {
    return fake
  }
  return async (domain) => {
    const resolver = new Resolver({ timeout: QUERY_TIMEOUT_MS, tries: 2 })
    resolver.setServers(PUBLIC_RESOLVERS)
    const records = await resolver.resolveMx(domain)
    return records.map((record) => record.exchange)
  }
}

export async function readMailboxMx(
  domain: string,
  ours: readonly string[],
  resolver: MxResolver = defaultMxResolver()
): Promise<MailboxMxState> {
  let hosts: string[]
  try {
    hosts = await Promise.race([
      resolver(domain),
      new Promise<never>((_resolve, reject) => {
        setTimeout(() => {
          reject(new Error("dns timeout"))
        }, TOTAL_TIMEOUT_MS).unref()
      }),
    ])
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    return typeof code === "string" && NO_RECORD.has(code) ? "missing" : "unknown"
  }
  return classifyMx(hosts, ours)
}

import type { MailboxDnsRecord } from "@qticaret/types/control-plane"

/**
 * Where a shop's mailboxes live (docs/27 §6.2, M7), behind one interface so
 * the panel's screen stays the same whichever provider holds them:
 * scenario A, our own Mailcow (`mailcow.ts`); B, after the company, a
 * reseller (Titan, OpenSRS: M8); `fake` for tests and a developer's
 * machine. Kept small on purpose: what each of them can do.
 *
 * Every remove takes "not found" as done (a teardown can run again); a
 * domain added twice is no error (a set-up may run again), any other add
 * that finds the address taken is `exists`. A password goes in
 * and never comes back out; no method returns or logs it, and an error
 * carries only its code (`MailboxProviderError`), never the provider's
 * words (they may quote the request).
 */

export type MailboxProviderKind = "mailcow" | "fake"

export interface MailboxLimits {
  /** The mailbox's size, MiB. */
  quotaMb: number
  /** Messages it may send an hour (0: none set; never used by us). */
  sendsPerHour: number
}

export interface DomainInput extends MailboxLimits {
  domain: string
  /** The most mailboxes the domain may hold at the provider (ours counts first). */
  maxMailboxes: number
}

export interface MailboxInput extends MailboxLimits {
  localPart: string
  domain: string
  /** The person's name as mail shows it ("" for none). */
  name: string
  password: string
}

export interface MailboxProvider {
  readonly kind: MailboxProviderKind
  /** The domain taken (with its DKIM key and the domain's sending limit). */
  addDomain: (input: DomainInput) => Promise<void>
  /** The domain let go; `not_empty` while a mailbox is left. */
  removeDomain: (domain: string) => Promise<void>
  /** The records the shop adds to its DNS: MX, SPF, DKIM, DMARC, client set-up. */
  dnsRecords: (domain: string) => Promise<MailboxDnsRecord[]>
  /** The MX hosts that are this provider's (lower case, no trailing dot). */
  mxHosts: () => readonly string[]
  /** A mailbox made with its size and its hourly sending limit; all or nothing. */
  createMailbox: (input: MailboxInput) => Promise<void>
  deleteMailbox: (address: string) => Promise<void>
  /**
   * Every mailbox the provider holds on `domain` (lower case), ours or not
   * (review O1: a make that half failed may have left one we have no row
   * for). Never an address on another domain.
   */
  listMailboxes: (domain: string) => Promise<string[]>
  /** Login and sending stopped (`false`, mail still accepted) or allowed again. */
  setActive: (address: string, active: boolean) => Promise<void>
  setPassword: (address: string, password: string) => Promise<void>
  setLimits: (address: string, limits: MailboxLimits) => Promise<void>
  /** Bytes used per address asked for; an address the provider does not know is left out. */
  usage: (addresses: readonly string[]) => Promise<Map<string, number>>
  addAlias: (alias: string, target: string) => Promise<void>
  removeAlias: (alias: string) => Promise<void>
  /** The web mail's address (one click from the panel), or null when it has none. */
  webmailUrl: () => string | null
}

export type MailboxProviderErrorCode =
  "exists" | "not_found" | "not_empty" | "weak_password" | "rejected" | "unreachable"

/** A provider's refusal or failure, by code only. */
export class MailboxProviderError extends Error {
  constructor(readonly code: MailboxProviderErrorCode) {
    super(`mailbox_provider.${code}`)
    this.name = "MailboxProviderError"
  }
}

const CODES: readonly MailboxProviderErrorCode[] = [
  "exists",
  "not_found",
  "not_empty",
  "weak_password",
  "rejected",
  "unreachable",
]

/**
 * The code of a provider's error, also once a workflow has passed it on
 * (the orchestrator hands back a plain copy: its message is kept).
 */
export function providerCodeOf(error: unknown): MailboxProviderErrorCode | null {
  if (error instanceof MailboxProviderError) {
    return error.code
  }
  const message = (error as { message?: unknown } | null)?.message
  const code =
    typeof message === "string" ? /^mailbox_provider\.([a-z_]+)$/.exec(message)?.[1] : undefined
  return CODES.find((each) => each === code) ?? null
}

/** A remove that takes "not found" as done. */
export async function ignoreMissing(run: () => Promise<void>): Promise<void> {
  try {
    await run()
  } catch (error) {
    if (providerCodeOf(error) !== "not_found") {
      throw error
    }
  }
}

/**
 * The records every provider's domain needs beside its own: MX, and SPF
 * with SES as the relay. DMARC is the sender's card's (docs/27 M1): one
 * record per name, never two.
 */
export function commonRecords(domain: string, mxHost: string): MailboxDnsRecord[] {
  return [
    { type: "MX", name: domain, value: `10 ${mxHost}`, purpose: "mx" },
    // Mail leaves through SES (docs/27 §6.2), so SES may send for the domain
    {
      type: "TXT",
      name: domain,
      value: "v=spf1 mx include:amazonses.com ~all",
      purpose: "spf",
    },
  ]
}

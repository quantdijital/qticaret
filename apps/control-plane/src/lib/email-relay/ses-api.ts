import type { EmailStream } from "@qticaret/types/control-plane"

/**
 * What the control plane asks of Amazon SES (adr/0090 §2, docs/27 §3.1),
 * narrowed to our use: a tenant per shop, a domain identity with Easy DKIM
 * and its own MAIL FROM, their association, one send. The real one is
 * `ses-client.ts` (AWS SDK v3, SESv2); the tests and a developer's machine
 * use `ses-fake.ts`. Nothing here logs a message or a key.
 */

export interface SesSendInput {
  tenantName: string
  configurationSet: string
  from: string
  to: string
  replyTo: string | null
  subject: string
  html: string
  text: string
  headers: readonly { name: string; value: string }[]
  /** Message tags: `shop_id`, `stream`, `template` (SES events carry them back). */
  tags: Readonly<Record<string, string>>
}

export interface SesApi {
  /** A tenant with its own suppression list (`SuppressionScope=TENANT`). */
  createTenant: (tenantName: string) => Promise<void>
  deleteTenant: (tenantName: string) => Promise<void>
  /** A domain identity with Easy DKIM: its three DKIM tokens. */
  createDomainIdentity: (domain: string) => Promise<{ dkimTokens: string[] }>
  deleteIdentity: (domain: string) => Promise<void>
  setMailFrom: (domain: string, mailFromDomain: string) => Promise<void>
  associate: (tenantName: string, resourceArn: string) => Promise<void>
  disassociate: (tenantName: string, resourceArn: string) => Promise<void>
  /**
   * docs/27 M6 O5: the platform's forwarding tenant, made when missing
   * (`AlreadyExistsException` is done), its own suppression list with no
   * reason SES adds an address for (security review O-1: one shop's code
   * e-mail marked as spam must not stop every shop's forwards to that
   * address). One that exists is set so again. A stop is ours, per shop
   * and target (`workflows/email/ses-events.ts`).
   */
  ensureTenant: (tenantName: string) => Promise<void>
  /**
   * An association made when missing: true when this call made it, false
   * when it was there already (`AlreadyExistsException`). A resource may
   * be associated with more than one tenant (SES tenants guide).
   */
  ensureAssociated: (tenantName: string, resourceArn: string) => Promise<boolean>
  /** Whether the domain verified (DKIM `SUCCESS`). */
  identityVerified: (domain: string) => Promise<boolean>
  send: (input: SesSendInput) => Promise<{ messageId: string }>
  /** docs/27 M6: a whole MIME message as is (a forward), to one recipient. */
  sendRaw: (input: SesRawSendInput) => Promise<{ messageId: string }>
}

export interface SesRawSendInput {
  tenantName: string
  configurationSet: string
  /** The MIME's own From, sent as `FromEmailAddress` too (review D-1: the identity SES checks). */
  from: string
  to: string
  raw: Buffer
  tags: Readonly<Record<string, string>>
}

/** Where the account's SES lives and what its two shared configuration sets are called. */
export interface SesAccount {
  region: string
  accountId: string
  configurationSets: Readonly<Record<EmailStream, string>>
}

/** Our tenant's SES name: one per shop, from its control plane id (`ten_…`). */
export const sesTenantName = (tenantId: string): string =>
  `qt-${tenantId.replace(/[^A-Za-z0-9_-]/g, "-")}`.slice(0, 64)

export const identityArn = (account: SesAccount, domain: string): string =>
  `arn:aws:ses:${account.region}:${account.accountId}:identity/${domain}`

export const configurationSetArn = (account: SesAccount, name: string): string =>
  `arn:aws:ses:${account.region}:${account.accountId}:configuration-set/${name}`

/** The MAIL FROM subdomain SES bounces through (SPF aligned to the shop's domain). */
export const mailFromDomainOf = (domain: string): string => `bounce.${domain}`

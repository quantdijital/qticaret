import type { EmailDnsRecord } from "@qticaret/types/control-plane"
import { dnsRecordsFor } from "./dns-records"
import { configurationSetArn, identityArn, mailFromDomainOf } from "./ses-api"
import type { SesAccount, SesApi } from "./ses-api"

/**
 * A shop's sender set up at SES (adr/0090 §2, docs/27 M1), each step with
 * its undo: the tenant (its own suppression list), the domain identity
 * (Easy DKIM), its MAIL FROM, the identity and the two shared configuration
 * sets associated with the tenant. A step that fails undoes the ones before
 * it, last first, and the error goes on; `teardown` undoes the whole when a
 * later step of the workflow fails. An undo that fails is reported, never
 * hides the first error.
 */

export interface SenderSetup {
  tenantName: string
  domain: string
}

export interface ProvisionedSender extends SenderSetup {
  records: EmailDnsRecord[]
}

interface Step {
  name: string
  run: () => Promise<void>
  undo: (() => Promise<void>) | null
}

function stepsFor(ses: SesApi, account: SesAccount, setup: SenderSetup, tokens: string[]): Step[] {
  const { tenantName, domain } = setup
  const sets = Object.values(account.configurationSets).map((name) =>
    configurationSetArn(account, name)
  )
  return [
    {
      name: "tenant",
      run: () => ses.createTenant(tenantName),
      undo: () => ses.deleteTenant(tenantName),
    },
    {
      name: "identity",
      run: async () => {
        const { dkimTokens } = await ses.createDomainIdentity(domain)
        tokens.push(...dkimTokens)
      },
      undo: () => ses.deleteIdentity(domain),
    },
    { name: "mail_from", run: () => ses.setMailFrom(domain, mailFromDomainOf(domain)), undo: null },
    ...[identityArn(account, domain), ...sets].map((arn) => ({
      name: `associate:${arn}`,
      run: () => ses.associate(tenantName, arn),
      undo: () => ses.disassociate(tenantName, arn),
    })),
  ]
}

export type UndoFailure = (step: string, error: unknown) => void

async function undoAll(done: Step[], onUndoFailure: UndoFailure): Promise<void> {
  for (const step of [...done].reverse()) {
    if (!step.undo) {
      continue
    }
    try {
      await step.undo()
    } catch (error) {
      onUndoFailure(step.name, error)
    }
  }
}

export async function provisionSender(
  ses: SesApi,
  account: SesAccount,
  setup: SenderSetup,
  onUndoFailure: UndoFailure
): Promise<ProvisionedSender> {
  const tokens: string[] = []
  const done: Step[] = []
  for (const step of stepsFor(ses, account, setup, tokens)) {
    try {
      await step.run()
    } catch (error) {
      await undoAll(done, onUndoFailure)
      throw error
    }
    done.push(step)
  }
  return { ...setup, records: dnsRecordsFor(setup.domain, tokens, account.region) }
}

/** Undoes a whole setup (the workflow's compensation): associations, identity, tenant. */
export async function teardownSender(
  ses: SesApi,
  account: SesAccount,
  setup: SenderSetup,
  onUndoFailure: UndoFailure
): Promise<void> {
  await undoAll(stepsFor(ses, account, setup, []), onUndoFailure)
}

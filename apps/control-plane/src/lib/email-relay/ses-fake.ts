import { randomUUID } from "node:crypto"
import type { SesApi, SesRawSendInput, SesSendInput } from "./ses-api"

/**
 * SES in memory, for the tests and a developer's machine (`CP_EMAIL_SES=fake`):
 * it keeps what was made and sent, and can be told to fail one call by name.
 * No network.
 */
export interface FakeSes extends SesApi {
  tenants: Set<string>
  identities: Map<string, { mailFrom: string | null; verified: boolean }>
  associations: Set<string>
  /** The reasons SES adds an address to each tenant's own list for (`ensureTenant`: none). */
  tenantSuppression: Map<string, string[]>
  sent: SesSendInput[]
  /** docs/27 M6: forwards sent as raw MIME. */
  sentRaw: SesRawSendInput[]
  /**
   * The next call of this name throws: an AWS error's name when given
   * (`MessageRejected`: a refusal; `TimeoutError`: SES may have taken it),
   * and its HTTP status when given (a 4xx refusal, a 5xx unknown).
   */
  failNext: (call: keyof SesApi, errorName?: string, httpStatusCode?: number) => void
  verify: (domain: string) => void
}

export function createFakeSes(): FakeSes {
  const failing = new Map<keyof SesApi, { name?: string; status?: number }>()
  const check = async (call: keyof SesApi): Promise<void> => {
    await Promise.resolve()
    const failure = failing.get(call)
    if (failure) {
      failing.delete(call)
      const error = new Error(`fake ses: ${call} failed`)
      if (failure.name) {
        error.name = failure.name
      }
      if (failure.status !== undefined) {
        Object.assign(error, { $metadata: { httpStatusCode: failure.status, attempts: 1 } })
      }
      throw error
    }
  }
  const fake: FakeSes = {
    tenants: new Set(),
    identities: new Map(),
    associations: new Set(),
    tenantSuppression: new Map(),
    sent: [],
    sentRaw: [],
    failNext: (call, errorName, httpStatusCode) => {
      failing.set(call, {
        ...(errorName ? { name: errorName } : {}),
        ...(httpStatusCode === undefined ? {} : { status: httpStatusCode }),
      })
    },
    verify: (domain) => {
      const identity = fake.identities.get(domain)
      if (identity) {
        identity.verified = true
      }
    },
    createTenant: async (name) => {
      await check("createTenant")
      if (fake.tenants.has(name)) {
        throw new Error("fake ses: tenant exists")
      }
      fake.tenants.add(name)
      fake.tenantSuppression.set(name, ["BOUNCE", "COMPLAINT"])
    },
    deleteTenant: async (name) => {
      await check("deleteTenant")
      fake.tenants.delete(name)
    },
    createDomainIdentity: async (domain) => {
      await check("createDomainIdentity")
      fake.identities.set(domain, { mailFrom: null, verified: false })
      return { dkimTokens: ["tok1", "tok2", "tok3"] }
    },
    deleteIdentity: async (domain) => {
      await check("deleteIdentity")
      // Strict on purpose: a teardown must take every association off first (docs/27 M6 O5)
      if ([...fake.associations].some((key) => key.endsWith(`:identity/${domain}`))) {
        throw new Error("fake ses: identity still associated")
      }
      fake.identities.delete(domain)
    },
    setMailFrom: async (domain, mailFrom) => {
      await check("setMailFrom")
      const identity = fake.identities.get(domain)
      if (!identity) {
        throw new Error("fake ses: no identity")
      }
      identity.mailFrom = mailFrom
    },
    associate: async (tenant, arn) => {
      await check("associate")
      fake.associations.add(`${tenant}|${arn}`)
    },
    disassociate: async (tenant, arn) => {
      await check("disassociate")
      fake.associations.delete(`${tenant}|${arn}`)
    },
    ensureTenant: async (name) => {
      await check("ensureTenant")
      fake.tenants.add(name)
      fake.tenantSuppression.set(name, [])
    },
    ensureAssociated: async (tenant, arn) => {
      await check("ensureAssociated")
      const key = `${tenant}|${arn}`
      if (fake.associations.has(key)) {
        return false
      }
      fake.associations.add(key)
      return true
    },
    identityVerified: async (domain) => {
      await check("identityVerified")
      return fake.identities.get(domain)?.verified === true
    },
    send: async (input) => {
      await check("send")
      fake.sent.push(input)
      return { messageId: `fake-${randomUUID()}` }
    },
    sendRaw: async (input) => {
      await check("sendRaw")
      fake.sentRaw.push(input)
      return { messageId: `fake-${randomUUID()}` }
    },
  }
  return fake
}

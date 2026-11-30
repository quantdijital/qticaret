import { MailboxProviderError, commonRecords } from "./provider"
import type { MailboxLimits, MailboxProvider } from "./provider"

/**
 * The in-memory provider (`CP_MAILBOX_PROVIDER=fake`): tests and a
 * developer's machine. Behaves as the contract says (`provider.ts`):
 * `exists` on a second add, "not found" is done on a remove, `not_empty`
 * for a domain with mailboxes. It keeps a password's length only, so a
 * test can see one was set without the fake ever holding it. `fail`
 * makes the next call of a method throw (compensation tests).
 */

export const FAKE_MX_HOST = "mx.posta.test"

export interface FakeMailbox extends MailboxLimits {
  name: string
  active: boolean
  passwordLength: number
  passwordChanges: number
  usedBytes: number
}

export interface FakeMailboxProvider extends MailboxProvider {
  domains: Map<string, { maxMailboxes: number }>
  mailboxes: Map<string, FakeMailbox>
  aliases: Map<string, string>
  /** The next call of `method` fails with `code`. */
  fail: (method: keyof MailboxProvider, code?: MailboxProviderError["code"]) => void
  reset: () => void
}

const domainOf = (address: string): string => address.slice(address.lastIndexOf("@") + 1)

export function createFakeMailboxProvider(): FakeMailboxProvider {
  const domains = new Map<string, { maxMailboxes: number }>()
  const mailboxes = new Map<string, FakeMailbox>()
  const aliases = new Map<string, string>()
  const failing = new Map<string, MailboxProviderError["code"]>()

  const check = async (method: string): Promise<void> => {
    await Promise.resolve()
    const code = failing.get(method)
    if (code) {
      failing.delete(method)
      throw new MailboxProviderError(code)
    }
  }
  const mailbox = (address: string): FakeMailbox => {
    const found = mailboxes.get(address)
    if (!found) {
      throw new MailboxProviderError("not_found")
    }
    return found
  }

  return {
    kind: "fake",
    domains,
    mailboxes,
    aliases,
    fail: (method, code = "unreachable") => {
      failing.set(method, code)
    },
    reset: () => {
      domains.clear()
      mailboxes.clear()
      aliases.clear()
      failing.clear()
    },
    addDomain: async (input) => {
      await check("addDomain")
      if (domains.has(input.domain)) {
        return
      }
      domains.set(input.domain, { maxMailboxes: input.maxMailboxes })
    },
    removeDomain: async (domain) => {
      await check("removeDomain")
      if ([...mailboxes.keys()].some((address) => domainOf(address) === domain)) {
        throw new MailboxProviderError("not_empty")
      }
      domains.delete(domain)
    },
    dnsRecords: async (domain) => {
      await check("dnsRecords")
      return [
        ...commonRecords(domain, FAKE_MX_HOST),
        {
          type: "TXT",
          name: `dkim._domainkey.${domain}`,
          value: "v=DKIM1;k=rsa;t=s;s=email;p=FAKE",
          purpose: "dkim",
        },
      ]
    },
    mxHosts: () => [FAKE_MX_HOST],
    createMailbox: async (input) => {
      await check("createMailbox")
      const address = `${input.localPart}@${input.domain}`
      if (!domains.has(input.domain)) {
        throw new MailboxProviderError("not_found")
      }
      if (mailboxes.has(address) || aliases.has(address)) {
        throw new MailboxProviderError("exists")
      }
      mailboxes.set(address, {
        name: input.name,
        quotaMb: input.quotaMb,
        sendsPerHour: input.sendsPerHour,
        active: true,
        passwordLength: input.password.length,
        passwordChanges: 0,
        usedBytes: 0,
      })
    },
    deleteMailbox: async (address) => {
      await check("deleteMailbox")
      mailboxes.delete(address)
    },
    listMailboxes: async (domain) => {
      await check("listMailboxes")
      return [...mailboxes.keys()].filter((address) => domainOf(address) === domain)
    },
    setActive: async (address, active) => {
      await check("setActive")
      mailbox(address).active = active
    },
    setPassword: async (address, password) => {
      await check("setPassword")
      const found = mailbox(address)
      found.passwordLength = password.length
      found.passwordChanges += 1
    },
    setLimits: async (address, limits) => {
      await check("setLimits")
      Object.assign(mailbox(address), limits)
    },
    usage: async (addresses) => {
      await check("usage")
      const used = new Map<string, number>()
      for (const address of addresses) {
        const found = mailboxes.get(address)
        if (found) {
          used.set(address, found.usedBytes)
        }
      }
      return used
    },
    addAlias: async (alias, target) => {
      await check("addAlias")
      if (mailboxes.has(alias) || aliases.has(alias)) {
        throw new MailboxProviderError("exists")
      }
      aliases.set(alias, target)
    },
    removeAlias: async (alias) => {
      await check("removeAlias")
      aliases.delete(alias)
    },
    webmailUrl: () => `https://${FAKE_MX_HOST}/SOGo/`,
  }
}

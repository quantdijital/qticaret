import type { MailboxDnsRecord } from "@qticaret/types/control-plane"
import { MailboxProviderError, commonRecords, ignoreMissing } from "./provider"
import type { MailboxProvider, MailboxProviderErrorCode } from "./provider"
import { readCapped } from "./read-capped"

/**
 * Scenario A (docs/27 §6.2, M7): our own Mailcow on a VDS, through its REST
 * API (`/api/v1/...`, the key in `X-API-Key`; mailcow-dockerized
 * `data/web/api/openapi.yaml`). A write answers 200 even when it failed:
 * its messages say (`type` `success`, or `danger`/`error` with the
 * language key in `msg`). Sizes go in MiB, usage comes back in bytes.
 *
 * Neither the key nor a password is ever logged or put in an error: an
 * error carries its code only (`MailboxProviderError`). No redirect is
 * followed (the key would go with it), each call is held to 10 seconds
 * (a change makes two: the shop's side waits 35, review D4) and its
 * answer to 256 KB (D5). `access_denied` is a refusal, never "not found"
 * (D1): a remove it answers is not done.
 */

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface MailcowOptions {
  /** The API's base, `https://mail.example.com` (no trailing slash). */
  url: string
  apiKey: string
  /** The MX host shops point at; the API's host when not set. */
  mxHost?: string | undefined
  /** The web mail (SOGo) shops open; `<url>/SOGo/` when not set. */
  webmailUrl?: string | undefined
  fetch?: Fetch | undefined
}

export const MAILCOW_TIMEOUT_MS = 10_000
// A hundred mailboxes' rows with their attributes: far below this
export const MAILCOW_ANSWER_MAX_BYTES = 256 * 1024
// Mailcow's DKIM selector as it makes keys (`add/domain` `dkim_selector`)
const DKIM_SELECTOR = "dkim"
const DKIM_KEY_SIZE = 2048

const EXISTS = new Set(["object_exists", "domain_exists", "is_alias_or_mailbox", "aliasd_exists"])
const NOT_FOUND = new Set(["domain_not_found", "mailbox_invalid", "alias_invalid"])

interface Message {
  type?: unknown
  msg?: unknown
}

/** A write's messages, read for success or the first failure's key (never its values). */
export function writeOutcome(body: unknown): MailboxProviderErrorCode | null {
  const messages: Message[] = Array.isArray(body) ? (body as Message[]) : [body as Message]
  for (const message of messages) {
    const type = message.type
    if (type === "success" || type === "info" || type === "warning") {
      continue
    }
    const raw = message.msg
    const key: unknown = Array.isArray(raw) ? (raw as unknown[])[0] : raw
    if (typeof key !== "string") {
      return "rejected"
    }
    if (EXISTS.has(key)) {
      return "exists"
    }
    if (NOT_FOUND.has(key)) {
      return "not_found"
    }
    if (key === "domain_not_empty") {
      return "not_empty"
    }
    if (key === "password_complexity") {
      return "weak_password"
    }
    return "rejected"
  }
  return messages.length === 0 ? "rejected" : null
}

export function createMailcowProvider(options: MailcowOptions): MailboxProvider {
  const base = options.url.replace(/\/+$/, "")
  const doFetch = options.fetch ?? fetch
  const mxHost = (options.mxHost ?? new URL(base).hostname).toLowerCase().replace(/\.$/, "")
  const webmail = options.webmailUrl ?? `${base}/SOGo/`

  const call = async (method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> => {
    let response: Response
    try {
      response = await doFetch(`${base}/api/v1/${path}`, {
        method,
        headers: {
          "X-API-Key": options.apiKey,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(MAILCOW_TIMEOUT_MS),
      })
    } catch {
      throw new MailboxProviderError("unreachable")
    }
    if (response.status === 401 || response.status === 403 || response.status >= 500) {
      await response.body?.cancel().catch(() => undefined)
      throw new MailboxProviderError("unreachable")
    }
    let text: string | null
    try {
      text = await readCapped(response, MAILCOW_ANSWER_MAX_BYTES)
    } catch {
      throw new MailboxProviderError("unreachable")
    }
    if (text === null) {
      throw new MailboxProviderError("rejected")
    }
    try {
      const data: unknown = JSON.parse(text)
      return data
    } catch {
      throw new MailboxProviderError("rejected")
    }
  }

  const write = async (path: string, body: unknown): Promise<void> => {
    const code = writeOutcome(await call("POST", path, body))
    if (code) {
      throw new MailboxProviderError(code)
    }
  }

  const exists = async (run: () => Promise<void>): Promise<void> => {
    try {
      await run()
    } catch (error) {
      if (!(error instanceof MailboxProviderError && error.code === "exists")) {
        throw error
      }
    }
  }

  const setLimits: MailboxProvider["setLimits"] = async (address, limits) => {
    await write("edit/mailbox", { items: [address], attr: { quota: limits.quotaMb } })
    await write("edit/rl-mbox", {
      items: [address],
      attr: { rl_value: limits.sendsPerHour, rl_frame: "h" },
    })
  }

  return {
    kind: "mailcow",
    addDomain: (input) =>
      exists(() =>
        write("add/domain", {
          domain: input.domain,
          description: input.domain,
          mailboxes: input.maxMailboxes,
          aliases: input.maxMailboxes * 10,
          defquota: input.quotaMb,
          maxquota: input.quotaMb,
          quota: input.quotaMb * Math.max(input.maxMailboxes, 1),
          active: 1,
          backupmx: 0,
          relay_all_recipients: 0,
          relay_unknown_only: 0,
          // The domain's own hourly limit: ten mailboxes' worth at most
          rl_value: input.sendsPerHour * 10,
          rl_frame: "h",
          dkim_selector: DKIM_SELECTOR,
          key_size: DKIM_KEY_SIZE,
          restart_sogo: 1,
        })
      ),
    removeDomain: (domain) => ignoreMissing(() => write("delete/domain", [domain])),
    dnsRecords: async (domain) => {
      const dkim = (await call("GET", `get/dkim/${encodeURIComponent(domain)}`)) as {
        dkim_txt?: unknown
        dkim_selector?: unknown
      } | null
      const records: MailboxDnsRecord[] = commonRecords(domain, mxHost)
      if (typeof dkim?.dkim_txt === "string" && dkim.dkim_txt !== "") {
        const selector = typeof dkim.dkim_selector === "string" ? dkim.dkim_selector : DKIM_SELECTOR
        records.push({
          type: "TXT",
          name: `${selector}._domainkey.${domain}`,
          value: dkim.dkim_txt,
          purpose: "dkim",
        })
      }
      records.push(
        { type: "CNAME", name: `autoconfig.${domain}`, value: mxHost, purpose: "autoconfig" },
        { type: "CNAME", name: `autodiscover.${domain}`, value: mxHost, purpose: "autodiscover" }
      )
      return records
    },
    mxHosts: () => [mxHost],
    createMailbox: async (input) => {
      const address = `${input.localPart}@${input.domain}`
      await write("add/mailbox", {
        local_part: input.localPart,
        domain: input.domain,
        name: input.name,
        password: input.password,
        password2: input.password,
        quota: input.quotaMb,
        active: 1,
        force_pw_update: 0,
      })
      try {
        await write("edit/rl-mbox", {
          items: [address],
          attr: { rl_value: input.sendsPerHour, rl_frame: "h" },
        })
      } catch (error) {
        // No mailbox without its sending limit: taken back, the error passed on
        await ignoreMissing(() => write("delete/mailbox", [address])).catch(() => undefined)
        throw error
      }
    },
    deleteMailbox: (address) => ignoreMissing(() => write("delete/mailbox", [address])),
    listMailboxes: async (domain) => {
      const wanted = domain.toLowerCase()
      const rows = await call("GET", `get/mailbox/all/${encodeURIComponent(wanted)}`)
      // Mailcow answers every mailbox it holds for a domain it does not know:
      // only this domain's addresses are taken, never another shop's
      const found = new Set<string>()
      for (const row of Array.isArray(rows) ? (rows as ({ username?: unknown } | null)[]) : []) {
        const username = typeof row?.username === "string" ? row.username.toLowerCase() : ""
        if (
          username.endsWith(`@${wanted}`) &&
          username.indexOf("@") === username.lastIndexOf("@")
        ) {
          found.add(username)
        }
      }
      return [...found]
    },
    setActive: (address, active) =>
      write("edit/mailbox", { items: [address], attr: { active: active ? 1 : 2 } }),
    setPassword: (address, password) =>
      write("edit/mailbox", { items: [address], attr: { password, password2: password } }),
    setLimits,
    usage: async (addresses) => {
      const used = new Map<string, number>()
      // One by one: a list by domain would add every mailbox for an unknown domain
      for (const address of addresses) {
        const row = (await call("GET", `get/mailbox/${encodeURIComponent(address)}`)) as {
          username?: unknown
          quota_used?: unknown
        } | null
        if (
          typeof row?.username === "string" &&
          row.username.toLowerCase() === address &&
          typeof row.quota_used === "number"
        ) {
          used.set(address, row.quota_used)
        }
      }
      return used
    },
    addAlias: (alias, target) =>
      write("add/alias", {
        address: alias,
        goto: target,
        active: 1,
        sogo_visible: 1,
        sender_allowed: 1,
      }),
    removeAlias: (alias) => ignoreMissing(() => write("delete/alias", [alias])),
    webmailUrl: () => webmail,
  }
}

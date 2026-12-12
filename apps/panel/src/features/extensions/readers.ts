import { formatCount, formatDateTime } from "@qticaret/admin-ui/lib/format"
import { FEATURE_REQUIRES } from "./flag-rules"
import { INTERNATIONAL_READY_FLAG } from "@/features/settings/international"
import { invoicingProviderOf } from "@/features/settings/api/einvoice"
import type { ExtensionFacts, ReadResult, Reading } from "./facts"
import { line } from "./facts"
import { readAccount, readGoogle } from "./read-accounts"
import type { ExtensionEntry } from "./registry"
import { EXTENSIONS } from "./registry"

/** The ready-made automations the "Otomatik e-postalar" entry gathers (docs/27 M4). */
export const AUTOMATION_SWITCHES = ["welcome", "review_request", "winback", "price_drop"] as const

/** `requires` for Taksit: any card provider, not one entry. */
export const CARD_PROVIDER = "card"

const onOff = (on: boolean) => line(on ? "live.on" : "live.off")

/** The entry whose flag is this key, for a requirement's name. */
const entryOfFlag = (key: string) => EXTENSIONS.find((entry) => entry.flag === key)?.id

function readFlag(key: string, facts: ExtensionFacts): ReadResult {
  if (!facts.features) {
    return null
  }
  const feature = facts.features.find((each) => each.key === key)
  if (!feature) {
    return "hidden"
  }
  const needed = FEATURE_REQUIRES[key]
  const other = needed ? facts.features.find((each) => each.key === needed) : undefined
  const requires = other && !other.enabled ? entryOfFlag(other.key) : undefined
  return { on: feature.enabled, live: onOff(feature.enabled), ...(requires ? { requires } : {}) }
}

/** A marketplace: the package grants the flag, the shop turns it on, then connects its account. */
function readMarketplace(entry: ExtensionEntry, facts: ExtensionFacts): ReadResult {
  const flag = readFlag(entry.flag ?? "", facts)
  if (flag === null || flag === "hidden" || !flag.on) {
    return flag
  }
  const account = readAccount(entry.credential ?? "", facts)
  if (account === null) {
    return null
  }
  return account !== "hidden" && account.on && !account.attention
    ? { ...account, on: true }
    : {
        on: true,
        live: line("live.accountMissing"),
        attention: { line: line("attention.accountMissing"), action: "actions.connectAccount" },
      }
}

function readInstallments(facts: ExtensionFacts): ReadResult {
  const payments = facts.payments
  if (!payments || !facts.overview) {
    return null
  }
  const card = facts.overview.some(
    (row) => (row.id === "paytr" || row.id === "iyzico") && row.state !== "not_set_up"
  )
  const most = payments.max_installment
  const reading: Reading = {
    on: payments.installments_enabled,
    live: payments.installments_enabled
      ? most > 0
        ? line("live.installments", { count: most })
        : line("live.installmentsAll")
      : line("live.off"),
  }
  // Taksit runs on a card provider: said, not blocked
  return card ? reading : { ...reading, requires: CARD_PROVIDER }
}

function readBank(facts: ExtensionFacts): ReadResult {
  const bank = facts.bank
  if (!bank) {
    return null
  }
  if (!bank.iban) {
    return { on: false, live: line("live.noAccount"), incomplete: true }
  }
  return {
    on: bank.enabled,
    live: bank.enabled
      ? line("live.bank", {
          bank: bank.bank_name || bank.account_holder,
          hours: bank.deadline_hours,
        })
      : line("live.off"),
    details: [
      { label: "fields.bank", value: bank.bank_name || "—" },
      { label: "fields.holder", value: bank.account_holder || "—" },
    ],
  }
}

function readInternational(facts: ExtensionFacts): ReadResult {
  if (!facts.features || !facts.international) {
    return null
  }
  const ready = facts.features.some((each) => each.key === INTERNATIONAL_READY_FLAG && each.enabled)
  const on = ready && facts.international.international_sales
  return ready
    ? {
        on,
        live: on
          ? line("live.currency", { code: facts.international.currency.toUpperCase() })
          : line("live.off"),
      }
    : { on: false, live: line("live.legalPending"), platformLock: true }
}

function readFeeds(facts: ExtensionFacts): ReadResult {
  const feeds = facts.feeds
  if (!feeds) {
    return null
  }
  if (!feeds.enabled) {
    return { on: false, live: line("live.off") }
  }
  const items = Math.max(0, ...feeds.targets.map((target) => target.item_count ?? 0))
  const built = feeds.targets
    .map((target) => target.generated_at)
    .filter(Boolean)
    .sort()
    .at(-1)
  const reading: Reading = {
    on: true,
    live: line("live.feeds", { targets: feeds.targets.length, count: formatCount(items) }),
    strip: [
      { label: "targets", value: formatCount(feeds.targets.length) },
      { label: "items", value: formatCount(items) },
      ...(built ? [{ label: "built", value: formatDateTime(built) }] : []),
    ],
  }
  return feeds.storefront_set
    ? reading
    : {
        ...reading,
        attention: { line: line("attention.no_storefront"), action: "actions.finish" },
      }
}

function readAutomation(key: string, facts: ExtensionFacts): ReadResult {
  if (!facts.automations) {
    return null
  }
  const automation = facts.automations.find((each) => each.key === key)
  if (!automation) {
    return "hidden"
  }
  return {
    on: automation.enabled,
    live: automation.enabled
      ? line("live.sent30", { count: formatCount(automation.sent_30d) })
      : line("live.off"),
    strip: [{ label: "sent30", value: formatCount(automation.sent_30d) }],
  }
}

function readAutomations(facts: ExtensionFacts): ReadResult {
  if (!facts.automations) {
    return null
  }
  const mine = facts.automations.filter((each) =>
    (AUTOMATION_SWITCHES as readonly string[]).includes(each.key)
  )
  const on = mine.filter((each) => each.enabled).length
  const sent = mine.reduce((sum, each) => sum + each.sent_30d, 0)
  return {
    on: on > 0,
    live: on > 0 ? line("live.someOf", { on, total: mine.length }) : line("live.off"),
    strip: [
      { label: "running", value: `${on} / ${mine.length}` },
      { label: "sent30", value: formatCount(sent) },
    ],
  }
}

function readBirfatura(facts: ExtensionFacts): ReadResult {
  if (!facts.invoicing || !facts.birfatura) {
    return null
  }
  if (invoicingProviderOf(facts.invoicing.provider) !== "birfatura") {
    return { on: false, live: line("live.notConnected") }
  }
  const { token, last_pull: pull } = facts.birfatura
  if (!token || token.state === "unreadable") {
    return {
      on: true,
      live: line("live.tokenMissing"),
      attention: { line: line("attention.tokenMissing"), action: "actions.finish" },
    }
  }
  return {
    on: true,
    live: pull ? line("live.lastPull", { when: formatDateTime(pull.at) }) : line("live.connected"),
    strip: pull
      ? [
          { label: "lastPull", value: formatDateTime(pull.at) },
          { label: "orders", value: formatCount(pull.orders) },
        ]
      : [],
  }
}

function readParasut(facts: ExtensionFacts): ReadResult {
  const parasut = facts.parasut
  if (!parasut) {
    return null
  }
  const connection = parasut.connection
  if (!connection) {
    return parasut.available ? { on: false, live: line("live.notConnected") } : "hidden"
  }
  const reading: Reading = {
    on: true,
    live: line("live.connected"),
    details: [{ label: "fields.company", value: connection.company_id }],
  }
  return connection.status === "broken"
    ? {
        ...reading,
        attention: { line: line("attention.parasutBroken"), action: "actions.fixAccount" },
      }
    : reading
}

/** A tool with no state of its own: it opens its screen. */
const TOOL: Reading = { on: null }

/** How an entry stands by its sources: null while one has not answered. */
export function readExtension(entry: ExtensionEntry, facts: ExtensionFacts): ReadResult {
  switch (entry.id) {
    case "installments":
      return readInstallments(facts)
    case "bank_transfer":
      return readBank(facts)
    case "international":
      return readInternational(facts)
    case "birfatura":
      return readBirfatura(facts)
    case "parasut":
      return readParasut(facts)
    case "google":
      return readGoogle(facts)
    case "product_feeds":
      return readFeeds(facts)
    case "automations":
      return readAutomations(facts)
    case "accounting_package":
    case "ai_writing":
    case "mailboxes":
    case "wordpress":
    case "migration_files":
      return TOOL
    default:
      break
  }
  if (entry.toggle?.type === "automation") {
    return readAutomation(entry.toggle.key, facts)
  }
  if (entry.flag && entry.credential) {
    return readMarketplace(entry, facts)
  }
  if (entry.flag) {
    return readFlag(entry.flag, facts)
  }
  return entry.credential ? readAccount(entry.credential, facts) : TOOL
}

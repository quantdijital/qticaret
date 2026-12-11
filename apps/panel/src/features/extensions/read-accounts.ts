import { formatCount, formatDateTime } from "@qticaret/admin-ui/lib/format"
import type { ProviderAccount } from "@/features/settings/api/payments"
import type { ExtensionFacts, Fact, ReadResult, Reading } from "./facts"
import { line } from "./facts"

/** Providers the integrations overview lists: it says whether each is offered and where it stands. */
const IN_OVERVIEW: ReadonlySet<string> = new Set([
  "paytr",
  "iyzico",
  "aras",
  "yurtici",
  "dhlecommerce",
  "surat",
  "ptt",
  "netgsm",
  "meta",
  "ga4",
])

const STORED_STATES: ReadonlySet<string> = new Set(["connected", "unverified"])
const REFUSED_STATES: ReadonlySet<string> = new Set(["rejected", "unreadable"])

/** Facts of a stored account: test or live, when it was last verified. */
function accountFacts(account: ProviderAccount | undefined): { strip: Fact[]; details: Fact[] } {
  if (!account || account.state === "not_configured") {
    return { strip: [], details: [] }
  }
  const settings = account.settings ?? {}
  const strip: Fact[] = [{ label: "state", value: line(`states.${account.state}`) }]
  if (typeof settings["test_mode"] === "boolean") {
    strip.push({ label: "mode", value: line(settings["test_mode"] ? "mode.test" : "mode.live") })
  }
  if (account.verified_at) {
    strip.push({ label: "verified", value: formatDateTime(account.verified_at) })
  }
  const details: Fact[] = []
  for (const field of ["merchant_id", "customer_code", "customer_id", "msgheader", "pixel_id"]) {
    const value = settings[field]
    if (typeof value === "string" && value !== "") {
      details.push({ label: `fields.${field}`, value })
    }
  }
  if (typeof settings["measurement_id"] === "string") {
    details.push({ label: "fields.measurement_id", value: settings["measurement_id"] })
  }
  if (typeof settings["host"] === "string") {
    details.push({ label: "fields.host", value: settings["host"] })
  }
  if (account.updated_at) {
    details.push({ label: "updated", value: formatDateTime(account.updated_at) })
  }
  return { strip, details }
}

/** The live line of a running account. */
function liveOf(account: ProviderAccount | undefined) {
  const settings = account?.settings ?? {}
  if (settings["test_mode"] === true) {
    return line("live.testMode")
  }
  if (typeof settings["msgheader"] === "string" && settings["msgheader"] !== "") {
    return line("live.sender", { name: settings["msgheader"] })
  }
  return line("live.connected")
}

/**
 * A provider account: the overview's word where it lists the provider (a
 * provider it leaves out is suspended or has no platform app: not
 * offered), the accounts' own state otherwise.
 */
export function readAccount(id: string, facts: ExtensionFacts): ReadResult {
  const account = facts.accounts?.accounts.find((each) => each.provider === id)
  if (IN_OVERVIEW.has(id)) {
    if (!facts.overview) {
      return null
    }
    const row = facts.overview.find((each) => each.id === id)
    if (!row) {
      return "hidden"
    }
    const extra = accountFacts(account)
    const base = { strip: extra.strip, details: extra.details }
    if (row.state === "not_set_up" || row.state === "off") {
      return { on: false, live: line("live.notConnected"), ...base }
    }
    const reading: Reading = { on: true, live: liveOf(account), ...base }
    return row.state === "attention"
      ? {
          ...reading,
          attention: {
            line: line(`attention.${row.notes[0]?.code ?? "unverified"}`),
            action: "actions.fixAccount",
          },
        }
      : withPtt(id, reading, facts)
  }
  if (!facts.accounts) {
    return null
  }
  const state = account?.state ?? "not_configured"
  if (state === "not_configured") {
    return facts.accounts.unavailable?.includes(id)
      ? "hidden"
      : { on: false, live: line(id === "smtp" ? "live.platformMail" : "live.notConnected") }
  }
  const reading: Reading = { on: true, live: liveOf(account), ...accountFacts(account) }
  return REFUSED_STATES.has(state) || !STORED_STATES.has(state)
    ? {
        ...reading,
        attention: { line: line(`attention.${state}`), action: "actions.fixAccount" },
      }
    : reading
}

/** PTT: its barcode ranges run out; few left asks for a new range (the server decides "few"). */
function withPtt(id: string, reading: Reading, facts: ExtensionFacts): Reading {
  if (id !== "ptt" || !facts.ptt) {
    return reading
  }
  const remaining = facts.ptt.remaining
  const strip: Fact[] = [
    ...(reading.strip ?? []),
    { label: "barcodes", value: formatCount(remaining) },
  ].slice(-3)
  const live = line("live.barcodes", { count: formatCount(remaining) })
  return facts.ptt.low
    ? {
        ...reading,
        live,
        strip,
        attention: {
          line: line("attention.pttLow", { count: formatCount(remaining) }),
          action: "actions.addRange",
        },
      }
    : { ...reading, live, strip }
}

/** Google's account: the overview says whether the platform offers it and what it lacks. */
export function readGoogle(facts: ExtensionFacts): ReadResult {
  if (!facts.overview) {
    return null
  }
  const row = facts.overview.find((each) => each.id === "google")
  if (!row) {
    return "hidden"
  }
  if (row.state === "not_set_up" || row.state === "off") {
    return { on: false, live: line("live.notConnected") }
  }
  const google = facts.google
  const sync = google?.last_sync
  const reading: Reading = {
    on: true,
    live: sync
      ? line("live.googleSync", { count: formatCount(sync.sent) })
      : line("live.connected"),
    strip: sync
      ? [
          { label: "sent", value: formatCount(sync.sent) },
          { label: "failed", value: formatCount(sync.failed) },
          { label: "lastSync", value: formatDateTime(sync.at) },
        ]
      : [],
    details: [
      ...(google?.email ? [{ label: "fields.email", value: google.email }] : []),
      ...(google?.merchant_id ? [{ label: "fields.merchant_id", value: google.merchant_id }] : []),
      ...(google?.search_console.site
        ? [{ label: "fields.site", value: google.search_console.site }]
        : []),
    ],
  }
  return row.state === "attention"
    ? {
        ...reading,
        attention: {
          line: line(`attention.${row.notes[0]?.code ?? "unverified"}`),
          action: "actions.finish",
        },
      }
    : reading
}

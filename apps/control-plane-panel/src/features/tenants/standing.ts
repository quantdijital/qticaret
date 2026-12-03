import type { TFunction } from "i18next"
import { formatDate, formatRelative } from "@qticaret/admin-ui/lib/format"
import type { TargetHealth, UsageHealth } from "@/features/monitoring/api"
import { setupProgress } from "@/features/monitoring/setup-rules"
import { probeErrorText } from "@/features/monitoring/words"
import type { ProvisioningState } from "@/features/provisioning/api"
import { codeText, kindName, sizeText, stepName } from "@/features/provisioning/words"
import type { TenantDetail } from "./api"
import { row, waiting } from "./standing-row"
import type { StandingRow } from "./standing-row"

/** The status panel's left card ("Durum"): is the shop running as it should (rules only). */

// A backup older than this is worth a look (the nightly backup missed a night)
const BACKUP_STALE_MS = 48 * 3_600_000
const SET_UP: readonly string[] = ["active", "restricted", "suspended"]

function healthRow(t: TFunction, shop: TenantDetail, usage: UsageHealth | undefined): StandingRow {
  const label = t("standing.health.label")
  if (!SET_UP.includes(shop.tenant.status)) {
    return row("health", label, "general", "neutral", t("standing.health.notProbed"))
  }
  if (!usage) {
    return waiting(t, "health", label, "general")
  }
  const targets: ["backend" | "storefront", TargetHealth][] = [
    ["backend", usage.health.backend],
    ["storefront", usage.health.storefront],
  ]
  const bad = (state: "unhealthy" | "failing") =>
    targets.filter(([, target]) => target.standing?.state === state)
  // Which target fails, why and since when; two failing alike are said once ("Arka uç ve vitrin")
  const describe = (list: typeof targets, since: boolean) => {
    const lines = list.map(([name, target]) => {
      const standing = target.standing
      const what = standing?.error ? probeErrorText(t, standing.error) : null
      const when =
        since && standing?.unhealthy_since
          ? t("standing.health.since", { when: formatRelative(standing.unhealthy_since) })
          : null
      return { name: t(`health.targets.${name}`), rest: [what, when].filter(Boolean).join(" · ") }
    })
    const [first, second] = lines
    if (second !== undefined && first?.rest === second.rest) {
      const both = t("standing.health.both")
      return first.rest ? `${both} · ${first.rest}` : both
    }
    return lines.map((line) => [line.name, line.rest].filter(Boolean).join(" · ")).join("; ")
  }
  const unhealthy = bad("unhealthy")
  if (unhealthy.length > 0) {
    return row(
      "health",
      label,
      "general",
      "danger",
      t("health.state.unhealthy"),
      describe(unhealthy, true)
    )
  }
  const failing = bad("failing")
  if (failing.length > 0) {
    return row(
      "health",
      label,
      "general",
      "warning",
      t("health.state.failing"),
      describe(failing, false)
    )
  }
  if (usage.report.missing) {
    return row(
      "health",
      label,
      "general",
      "warning",
      t("standing.health.noReport"),
      t("standing.health.noReportText", { hours: usage.report.missing_after_hours })
    )
  }
  const checked = targets.find(([, target]) => target.standing)?.[1].standing
  if (!checked) {
    return row("health", label, "general", "neutral", t("health.state.unknown"))
  }
  return row(
    "health",
    label,
    "general",
    "success",
    t("health.state.healthy"),
    t("standing.health.checked", { when: formatRelative(checked.checked_at) })
  )
}

function operationRow(t: TFunction, runs: ProvisioningState | undefined): StandingRow {
  const label = t("standing.operation.label")
  if (!runs) {
    return waiting(t, "operation", label, "setup")
  }
  const run = runs.latest
  if (!run) {
    return row("operation", label, "setup", "neutral", t("standing.operation.none"))
  }
  const kind = kindName(t, run.kind)
  if (run.status === "running") {
    const step = (run.steps ?? []).find((each) => each.status === "running")
    return row(
      "operation",
      label,
      "setup",
      "info",
      t("standing.operation.running", { kind }),
      step ? stepName(t, step.name) : null
    )
  }
  const when = formatRelative(run.finished_at ?? run.started_at)
  if (run.status === "failed") {
    const failed = (run.steps ?? []).find((each) => each.status === "failed")
    const reason = codeText(t, failed?.error_code ?? run.error_code) ?? t("setup.unknownCode")
    return row(
      "operation",
      label,
      "setup",
      "danger",
      t("standing.operation.failed", { kind }),
      `${reason} · ${when}`
    )
  }
  return row(
    "operation",
    label,
    "setup",
    "success",
    t("standing.operation.succeeded", { kind }),
    [when, run.requested_by_name].filter(Boolean).join(" · ")
  )
}

function versionRow(t: TFunction, shop: TenantDetail): StandingRow {
  const label = t("standing.version.label")
  const { reported, target, matches } = shop.version
  if (!reported) {
    return row("version", label, "setup", "neutral", t("standing.version.noReport"))
  }
  if (!target) {
    return row(
      "version",
      label,
      "setup",
      "neutral",
      reported.version,
      t("standing.version.noTarget")
    )
  }
  if (matches === false) {
    return row(
      "version",
      label,
      "setup",
      "warning",
      reported.version,
      t("standing.version.offTarget", { target: target.version })
    )
  }
  return row("version", label, "setup", "success", reported.version, t("standing.version.onTarget"))
}

function backupRow(t: TFunction, shop: TenantDetail, now: Date): StandingRow {
  const label = t("standing.backup.label")
  const last = shop.backup
  if (!last) {
    return SET_UP.includes(shop.tenant.status)
      ? row("backup", label, "setup", "warning", t("backup.state.none"))
      : row(
          "backup",
          label,
          "setup",
          "neutral",
          t(
            shop.tenant.status === "provisioning" ? "standing.backup.notYet" : "standing.closedShop"
          )
        )
  }
  const when = formatRelative(last.at, now)
  if (last.status === "failed") {
    return row(
      "backup",
      label,
      "setup",
      "danger",
      t("standing.backup.failed"),
      `${codeText(t, last.error_code) ?? t("setup.unknownCode")} · ${when}`
    )
  }
  const size = last.bytes === null ? null : sizeText(last.bytes)
  const detail = [size, last.files ? t("backup.files") : null].filter(Boolean).join(" · ") || null
  const stale = now.getTime() - new Date(last.at).getTime() > BACKUP_STALE_MS
  return row("backup", label, "setup", stale ? "warning" : "success", when, detail)
}

function setupRow(t: TFunction, shop: TenantDetail, usage: UsageHealth | undefined): StandingRow {
  const label = t("standing.setup.label")
  if (!SET_UP.includes(shop.tenant.status)) {
    return row(
      "setup",
      label,
      "general",
      "neutral",
      t(shop.tenant.status === "provisioning" ? "standing.setup.notYet" : "standing.closedShop")
    )
  }
  if (!usage) {
    return waiting(t, "setup", label, "general")
  }
  const progress = setupProgress(usage.setup?.setup)
  if (!progress) {
    return row("setup", label, "general", "neutral", t("standing.setup.noReport"))
  }
  const counted = t("standing.setup.count", { done: progress.done, total: progress.total })
  if (progress.complete) {
    return row("setup", label, "general", "success", counted, t("standing.setup.complete"))
  }
  const missing = progress.missing.map((key) => t(`setupStatus.steps.${key}`)).join(", ")
  return row(
    "setup",
    label,
    "general",
    "warning",
    counted,
    t("standing.setup.missing", { missing })
  )
}

function closureRow(t: TFunction, shop: TenantDetail): StandingRow | null {
  const { status } = shop.tenant
  const { closure } = shop
  const label = t("standing.closure.label")
  if (status === "closing") {
    return row("closure", label, "setup", "warning", t("standing.closure.closing"))
  }
  if (status !== "closed") {
    return null
  }
  if (closure.purged_at) {
    return row(
      "closure",
      label,
      "setup",
      "neutral",
      t("standing.closure.purged"),
      formatDate(closure.purged_at)
    )
  }
  return row(
    "closure",
    label,
    "setup",
    "neutral",
    t("standing.closure.closed", {
      when: formatRelative(closure.closed_at ?? shop.tenant.status_changed_at),
    }),
    closure.retain_until
      ? t("standing.closure.retained", { date: formatDate(closure.retain_until) })
      : null
  )
}

/** The left card ("Durum"): is the shop running as it should. Runs only for who reads them. */
export function operationalRows(
  t: TFunction,
  input: {
    shop: TenantDetail
    usage: UsageHealth | undefined
    runs: ProvisioningState | undefined | null
    now: Date
  }
): StandingRow[] {
  const { shop, usage, runs, now } = input
  return [
    closureRow(t, shop),
    healthRow(t, shop, usage),
    runs === null ? null : operationRow(t, runs),
    versionRow(t, shop),
    backupRow(t, shop, now),
    setupRow(t, shop, usage),
  ].filter((each): each is StandingRow => each !== null)
}

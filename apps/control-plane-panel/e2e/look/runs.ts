import { NOW, dayOf } from "./fleet"
import type { Shop } from "./fleet"

/**
 * The look harness's runs: a live upgrade, a live backup, a setup under
 * way, a setup that failed at its migrations with what it had made undone,
 * an upgrade that came back on the old release, failed backups. Steps and
 * codes are the control plane's own (`RUN_STEPS`, `PROVISIONING_CODES`).
 */

const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
const DAY = 24 * HOUR

export const RUN_STEPS: Record<string, string[]> = {
  create: [
    "allocate",
    "secrets",
    "database",
    "migrate",
    "bootstrap",
    "profile",
    "sector_pack",
    "preset",
    "sample_catalog",
    "plan_document",
    "start",
    "health",
    "record_images",
    "api_url",
    "owner_invite",
    "activate",
  ],
  upgrade: [
    "release",
    "backup",
    "upgrade_stop",
    "upgrade_migrate",
    "upgrade_start",
    "health",
    "record_images",
  ],
  backup: ["backup"],
  start: ["start", "health", "record_images", "api_url"],
}

type StepStatus = "pending" | "running" | "succeeded" | "skipped" | "failed" | "compensated"

interface StepPlan {
  status: StepStatus
  /** Seconds it took (running: since it started). */
  took: number
  code?: string
  output?: Record<string, unknown>
  created?: boolean
}

/** A run from its start (ms before now) and its steps' outcomes in order; the rest pending. */
function runOf(
  id: string,
  kind: string,
  startedAgo: number,
  plans: StepPlan[],
  status: "running" | "succeeded" | "failed",
  code: string | null = null
) {
  let at = NOW - startedAgo
  const steps = (RUN_STEPS[kind] ?? []).map((name, position) => {
    const plan = plans[position]
    if (!plan) {
      return {
        name,
        position,
        status: "pending",
        attempts: 0,
        created: false,
        error_code: null,
        output: null,
        started_at: null,
        finished_at: null,
      }
    }
    const started = at
    at += plan.took * SEC
    return {
      name,
      position,
      status: plan.status,
      attempts: plan.status === "pending" ? 0 : 1,
      created: plan.created ?? false,
      error_code: plan.code ?? null,
      output: plan.output ?? null,
      started_at: new Date(started).toISOString(),
      finished_at: plan.status === "running" ? null : new Date(at).toISOString(),
    }
  })
  return {
    id,
    kind,
    status,
    provider: "docker",
    requested_by: "Deniz Kaya",
    requested_by_name: "Deniz Kaya",
    port: null,
    error_code: code,
    started_at: new Date(NOW - startedAgo).toISOString(),
    finished_at: status === "running" ? null : new Date(at).toISOString(),
    steps,
  }
}

const ok = (took: number, output?: Record<string, unknown>): StepPlan => ({
  status: "succeeded",
  took,
  ...(output ? { output } : {}),
})

export function buildRuns() {
  const upgrade = runOf(
    "prun_upg_kuzey",
    "upgrade",
    3 * MIN + 12 * SEC,
    [
      ok(2, { from: "1.5.2", to: "1.6.0" }),
      ok(48, { bytes: 41_943_040, files: true }),
      ok(1),
      { status: "running", took: 141 },
    ],
    "running"
  )
  const backup = runOf(
    "prun_bak_lale",
    "backup",
    40 * SEC,
    [{ status: "running", took: 40 }],
    "running"
  )
  const setup = runOf(
    "prun_new_hatay",
    "create",
    6 * MIN + 5 * SEC,
    [
      ok(1, { port: 9231 }),
      ok(1),
      ok(6),
      ok(84),
      ok(22),
      ok(3, { filled: 6, kept: 0 }),
      ok(31, { version: 4, added: 212 }),
      ok(9, { version: 2, applied: true }),
      { status: "running", took: 207 },
    ],
    "running"
  )
  const failedSetup = runOf(
    "prun_new_uludag",
    "create",
    2 * HOUR + 14 * MIN,
    [
      { status: "compensated", took: 1, created: true, output: { port: 9232 } },
      { status: "compensated", took: 1, created: true },
      { status: "compensated", took: 7, created: true },
      { status: "failed", took: 312, code: "provisioning.migrate_timeout" },
    ],
    "failed",
    "provisioning.migrate_timeout"
  )
  const rolledBack = runOf(
    "prun_upg_atolye",
    "upgrade",
    3 * DAY + 2 * HOUR,
    [
      ok(2, { from: "1.5.0", to: "1.6.0" }),
      ok(51, { bytes: 38_010_880, files: true }),
      ok(1),
      ok(96),
      ok(14, { kept_running: true }),
      { status: "failed", took: 120, code: "provisioning.upgrade_rolled_back" },
    ],
    "failed",
    "provisioning.upgrade_rolled_back"
  )
  const backupFailed = (id: string, ago: number) =>
    runOf(
      id,
      "backup",
      ago,
      [{ status: "failed", took: 63, code: "provisioning.backup_disk_full" }],
      "failed",
      "provisioning.backup_disk_full"
    )
  const doneSetup = (id: string, ago: number) =>
    runOf(
      id,
      "create",
      ago,
      (RUN_STEPS["create"] ?? []).map(() => ok(9)),
      "succeeded"
    )
  return { upgrade, backup, setup, failedSetup, rolledBack, backupFailed, doneSetup }
}

type Run = ReturnType<typeof runOf>

/** Each shop's provisioning answer (`GET …/provisioning`), the runs newest first. */
export function provisioningOf(shop: Shop) {
  const r = buildRuns()
  const list: Run[] = (() => {
    switch (shop.slug) {
      case "kuzeybicakcilik":
        return [r.upgrade, r.doneSetup("prun_done_kuzey", 60 * DAY)]
      case "laletekstil":
        return [r.backup, r.doneSetup("prun_done_lale", 40 * DAY)]
      case "hataykunefe":
        return [r.setup]
      case "uludagkayak":
        return [r.failedSetup]
      case "atolyedemir":
        return [r.rolledBack, r.doneSetup("prun_done_atolye", 80 * DAY)]
      case "egezeytinevi":
        return [r.backupFailed("prun_bakf_ege", 5 * HOUR), r.doneSetup("prun_done_ege", 70 * DAY)]
      case "efesantika":
        return []
      default:
        return [r.doneSetup(`prun_done_${shop.slug}`, 30 * DAY)]
    }
  })()
  const latest = list[0] ?? null
  return {
    provisioner: "docker",
    latest,
    runs: list.map((run) => ({ ...run, steps: undefined })),
    images: null,
  }
}

const brief = (run: Run, shop: Shop | undefined, pick: "running" | "failed") => {
  const step = run.steps.find((each) => each.status === pick) ?? null
  return {
    run_id: run.id,
    kind: run.kind,
    status: run.status,
    tenant: shop ? { id: shop.id, name: shop.name, slug: shop.slug, status: shop.status } : null,
    started_at: run.started_at,
    finished_at: run.finished_at,
    error_code: run.error_code,
    requested_by: run.requested_by_name,
    step: step
      ? {
          name: step.name,
          position: step.position,
          started_at: step.started_at,
          error_code: step.error_code,
        }
      : null,
    steps: {
      total: run.steps.length,
      done: run.steps.filter((each) => each.status === "succeeded" || each.status === "skipped")
        .length,
    },
    silent: false,
  }
}

/** `GET /admin/cp/operations` (new in stage one). */
export function operationsOf(fleet: Shop[], quiet = false) {
  const by = (slug: string) => fleet.find((shop) => shop.slug === slug)
  const r = buildRuns()
  const running = quiet
    ? []
    : [
        brief(r.setup, by("hataykunefe"), "running"),
        brief(r.upgrade, by("kuzeybicakcilik"), "running"),
        brief(r.backup, by("laletekstil"), "running"),
      ]
  const failed = quiet
    ? []
    : [
        brief(r.failedSetup, by("uludagkayak"), "failed"),
        brief(r.backupFailed("prun_bakf_ege", 5 * HOUR), by("egezeytinevi"), "failed"),
        brief(r.backupFailed("prun_bakf_yoruk", 26 * HOUR), by("yorukhali"), "failed"),
        brief(r.rolledBack, by("atolyedemir"), "failed"),
      ]
  const days = Array.from({ length: 14 }, (_, index) => {
    const back = 13 - index
    return {
      day: dayOf(-back),
      succeeded: quiet
        ? back % 4 === 0
          ? 2
          : 0
        : ([3, 5, 2, 8, 4, 1, 0, 6, 9, 4, 3, 7, 5, 2][index] ?? 0),
      failed: quiet ? 0 : ([0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 0, 1, 1, 1][index] ?? 0),
    }
  })
  return { running, failed, counts: { running: running.length, failed_7d: failed.length }, days }
}

import { describe, expect, it } from "vitest"
import { i18next as i18n } from "@/lib/i18n"
import type { SubscriptionDetail } from "@/features/billing/api"
import type { UsageHealth } from "@/features/monitoring/api"
import { FAILED, RUNNING, state } from "@/test/runs"
import { NO_SUBSCRIPTION, QUIET_SUMMARY } from "@/test/shop-page"
import { SHOP } from "@/test/shops"
import { USAGE_HEALTH } from "@/test/usage-health"
import type { TenantDetail } from "./api"
import { operationalRows } from "./standing"
import { accountRows } from "./standing-account"
import { concernsOf } from "./standing-row"

const t = i18n.t.bind(i18n)
const NOW = new Date("2026-11-11T09:00:00.000Z")
const ACTIVE: TenantDetail = { ...SHOP, tenant: { ...SHOP.tenant, status: "active" } }

const healthy = (usage: UsageHealth): UsageHealth => ({
  ...usage,
  report: { ...usage.report, missing: false },
  health: {
    ...usage.health,
    backend: {
      ...usage.health.backend,
      standing: usage.health.backend.standing && {
        ...usage.health.backend.standing,
        state: "healthy",
        error: null,
      },
    },
    storefront: {
      ...usage.health.storefront,
      standing: usage.health.storefront.standing && {
        ...usage.health.storefront.standing,
        state: "healthy",
        error: null,
        unhealthy_since: null,
      },
    },
  },
})

const byKey = <T extends { key: string }>(rows: T[], key: string): T | undefined =>
  rows.find((row) => row.key === key)

describe("the shop page's status panel (stage two)", () => {
  it("names a failing target, why and since when, and puts it first among the concerns", () => {
    const rows = operationalRows(t, { shop: ACTIVE, usage: USAGE_HEALTH, runs: null, now: NOW })
    const health = byKey(rows, "health")
    expect(health?.tone).toBe("danger")
    expect(health?.detail).toMatch(/^Vitrin/)
    expect(concernsOf(rows)[0]?.key).toBe("health")
  })

  it("leaves the runs' row out for a role that does not read runs, and says a run under way or failed", () => {
    expect(
      byKey(
        operationalRows(t, { shop: ACTIVE, usage: undefined, runs: null, now: NOW }),
        "operation"
      )
    ).toBeUndefined()
    const running = byKey(
      operationalRows(t, { shop: ACTIVE, usage: undefined, runs: state(RUNNING), now: NOW }),
      "operation"
    )
    expect(running?.tone).toBe("info")
    const failed = byKey(
      operationalRows(t, { shop: ACTIVE, usage: undefined, runs: state(FAILED), now: NOW }),
      "operation"
    )
    expect(failed?.tone).toBe("danger")
    expect(failed?.word).toMatch(/başarısız/)
  })

  it("says a row is still being read rather than guessing", () => {
    const rows = operationalRows(t, { shop: ACTIVE, usage: undefined, runs: undefined, now: NOW })
    expect(byKey(rows, "health")?.loading).toBe(true)
    expect(concernsOf(rows).map((row) => row.key)).not.toContain("health")
  })

  it("is calm when nothing needs a look", () => {
    const shop: TenantDetail = {
      ...ACTIVE,
      backup: {
        status: "succeeded",
        at: "2026-11-11T03:00:00.000Z",
        bytes: 9_000_000,
        files: true,
        error_code: null,
        run_id: "prun_b",
      },
      version: { reported: null, target: null, matches: null },
    }
    const usage = healthy({ ...USAGE_HEALTH, setup: null })
    const rows = [
      ...operationalRows(t, { shop, usage, runs: null, now: NOW }),
      ...accountRows(t, { shop, billing: NO_SUBSCRIPTION, summary: QUIET_SUMMARY, now: NOW }),
    ]
    expect(concernsOf(rows)).toEqual([])
  })

  it("marks an overdue payment, waiting support and an open support access", () => {
    const billing: SubscriptionDetail = {
      ...NO_SUBSCRIPTION,
      subscription: {
        id: "sub_1",
        tenant_id: SHOP.tenant.id,
        package: null,
        price: 149_000,
        period: "monthly",
        started_on: "2026-08-01",
        trial_ends_on: null,
        current_period_start: "2026-11-01",
        current_period_end: "2026-12-01",
        grace_days: 7,
        grace_days_override: null,
        grace_override_reason: null,
        grace_days_effective: 7,
        status: "past_due",
      },
      charges: [
        {
          id: "chg_1",
          period: "monthly",
          period_start: "2026-11-01",
          period_end: "2026-12-01",
          amount: 149_000,
          list_amount: 149_000,
          currency_code: "TRY",
          due_on: "2026-11-01",
          status: "open",
          standing: "overdue",
          grace_ends_on: "2026-11-08",
          paid_on: null,
          method: null,
          reference: null,
          settled_by: null,
          settled_at: null,
          settle_reason: null,
          amount_reason: null,
          invoice_number: null,
        },
      ],
    }
    const rows = accountRows(t, {
      shop: ACTIVE,
      billing,
      summary: {
        support: { open: 2, waiting: 1, unread: 1, oldest_waiting_at: "2026-11-11T06:00:00.000Z" },
        support_access: {
          at: "2026-11-11T08:50:00.000Z",
          by: "Deniz Kaya",
          minutes: 30,
          expires_at: "2026-11-11T09:20:00.000Z",
        },
      },
      now: NOW,
    })
    expect(byKey(rows, "payment")?.tone).toBe("danger")
    expect(byKey(rows, "payment")?.word).toMatch(/gecikmiş/)
    expect(byKey(rows, "support")?.tone).toBe("warning")
    expect(byKey(rows, "access")?.word).toBe("Açık · 20 dk kaldı")
    expect(concernsOf(rows).map((row) => row.key)).toEqual(["payment", "support"])
  })
})

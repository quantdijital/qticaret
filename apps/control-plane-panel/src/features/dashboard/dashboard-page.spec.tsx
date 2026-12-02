import { screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { money } from "@/features/billing/words"
import type { Dashboard, FleetOverview } from "@/features/dashboard/api"
import type { Operations } from "@/features/provisioning/operations"
import { DashboardPage } from "@/features/dashboard/dashboard-page"
import { stubApi } from "@/test/api"
import { renderAs } from "@/test/member"

vi.mock("@tanstack/react-router", () => import("@/test/router-mock"))

/** The nearest ancestor matching `selector` (the test fails when there is none). */
function near(element: Element, selector: string): HTMLElement {
  const found = element.closest(selector)
  if (!(found instanceof HTMLElement)) {
    throw new Error(`no ${selector} around the element`)
  }
  return found
}

const shop = (id: string, name: string) => ({ id, name, slug: id, status: "active" as const })

const BOARD: Dashboard = {
  today: "2026-11-12",
  shops: { active: 4, restricted: 1, suspended: 1, provisioning: 1, total: 7 },
  revenue: {
    mrr: 259_167,
    paying_count: 4,
    trial: { count: 1, mrr: 49_000 },
    currency_code: "TRY",
  },
  overdue: {
    count: 2,
    total: 1_240_000,
    oldest: [
      {
        tenant: shop("ten_celik", "Çelik Atölyesi"),
        charge_id: "chg_1",
        due_on: "2026-10-03",
        amount: 50_000,
      },
      {
        tenant: shop("ten_bicak", "Bıçakçı Ahmet"),
        charge_id: "chg_2",
        due_on: "2026-11-02",
        amount: 1_190_000,
      },
    ],
  },
  renewals: {
    days: 30,
    from: "2026-11-12",
    to: "2026-12-11",
    count: 3,
    total: 200_000,
    open: { count: 2, total: 80_000 },
    projected: { count: 1, total: 120_000 },
    next: [
      {
        tenant: shop("ten_gumus", "Gümüş Kalem"),
        charge_id: "chg_3",
        due_on: "2026-11-12",
        amount: 10_000,
        projected: false,
      },
      {
        tenant: shop("ten_mylarte", "My L'arte"),
        charge_id: null,
        due_on: "2026-12-02",
        amount: 120_000,
        projected: true,
      },
    ],
  },
  health: {
    unhealthy: 1,
    failing: 1,
    stale: 2,
    stale_after_hours: 3,
    drift: 2,
    shops: [
      {
        tenant: shop("ten_mylarte", "My L'arte"),
        problem: "unhealthy",
        target: "backend",
        since: new Date(Date.now() - 20 * 60_000).toISOString(),
        error: "health.http_503",
      },
      {
        tenant: shop("ten_ege", "Ege Seramik"),
        problem: "stale",
        target: null,
        since: new Date(Date.now() - 5 * 3_600_000).toISOString(),
        error: null,
      },
    ],
  },
}

const EMPTY_HEALTH: Dashboard = {
  ...BOARD,
  overdue: { count: 0, total: 0, oldest: [] },
  health: { ...BOARD.health, unhealthy: 0, failing: 0, stale: 0, drift: 0, shops: [] },
}

const EMPTY: Dashboard = {
  ...BOARD,
  shops: { active: 0, restricted: 0, suspended: 0, provisioning: 0, total: 0 },
  revenue: { mrr: 0, paying_count: 0, trial: { count: 0, mrr: 0 }, currency_code: "TRY" },
  overdue: { count: 0, total: 0, oldest: [] },
  renewals: { ...BOARD.renewals, count: 0, total: 0, next: [] },
  health: { ...BOARD.health, unhealthy: 0, failing: 0, stale: 0, drift: 0, shops: [] },
}

const FLEET: FleetOverview = {
  live: 7,
  health: { healthy: 4, failing: 1, unhealthy: 1, unknown: 1 },
  versions: {
    rows: [
      { version: "1.6.0", shops: 4, target: true },
      { version: "1.5.2", shops: 2, target: false },
    ],
    on_target: 4,
    off_target: 2,
    no_report: 1,
  },
  setup: { complete: 4, incomplete: 2, no_report: 0 },
  backups: {
    succeeded: 4,
    failed: 1,
    never: 1,
    oldest: {
      tenant: shop("ten_ege", "Ege Seramik"),
      at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    },
  },
  views: { unhealthy: 2, off_target: 2, setup_incomplete: 2, overdue: 2, operating: 1 },
}

const CALM: FleetOverview = {
  ...FLEET,
  health: { healthy: 7, failing: 0, unhealthy: 0, unknown: 0 },
  versions: {
    ...FLEET.versions,
    off_target: 0,
    rows: [{ version: "1.6.0", shops: 7, target: true }],
  },
  setup: { complete: 7, incomplete: 0, no_report: 0 },
  backups: { ...FLEET.backups, failed: 0, never: 0 },
  views: { unhealthy: 0, off_target: 0, setup_incomplete: 0, overdue: 0, operating: 0 },
}

const OPS: Operations = {
  running: [
    {
      run_id: "prun_1",
      kind: "upgrade",
      status: "running",
      tenant: shop("ten_kuzey", "Kuzey Bıçakçılık"),
      started_at: new Date(Date.now() - 125_000).toISOString(),
      finished_at: null,
      error_code: null,
      requested_by: "Deniz Kaya",
      step: { name: "upgrade_migrate", position: 3, started_at: null, error_code: null },
      steps: { total: 7, done: 3 },
      silent: false,
    },
  ],
  failed: [
    {
      run_id: "prun_2",
      kind: "create",
      status: "failed",
      tenant: shop("ten_uludag", "Uludağ Kayak"),
      started_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      finished_at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      error_code: "provisioning.migrate_timeout",
      requested_by: null,
      step: {
        name: "migrate",
        position: 3,
        started_at: null,
        error_code: "provisioning.migrate_timeout",
      },
      steps: { total: 16, done: 0 },
      silent: false,
    },
  ],
  counts: { running: 1, failed_7d: 1 },
  days: Array.from({ length: 14 }, (_, index) => ({
    day: `2026-11-${String(index + 10).padStart(2, "0")}`,
    succeeded: index % 3,
    failed: index === 13 ? 1 : 0,
  })),
}

function controlPlane(board: Dashboard, fleet: FleetOverview, ops: Operations = OPS) {
  return stubApi((call) => {
    if (call.path === "/admin/cp/dashboard") return { status: 200, body: board }
    if (call.path === "/admin/cp/fleet-overview") return { status: 200, body: fleet }
    if (call.path === "/admin/cp/operations") return { status: 200, body: ops }
    if (call.path === "/admin/cp/support-requests/summary") {
      return { status: 200, body: { unread: 1, waiting: 2, open: 4, oldest_waiting_at: null } }
    }
    return { status: 404, body: { message: "cp.not_found" } }
  })
}

const card = (title: string) => near(screen.getByRole("heading", { name: title }), "section")

describe("Genel bakış (stage one of the redesign)", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("pictures the fleet by status and health, its versions and upkeep, every figure a link", async () => {
    controlPlane(BOARD, FLEET)
    renderAs(<DashboardPage />, "owner")
    await screen.findByRole("heading", { name: "Filo" })
    const fleet = card("Filo")
    expect(
      within(fleet).getByRole("img", { name: "Durum: Etkin 4, Kısıtlı 1, Askıda 1, Kuruluyor 1" })
    ).toBeInTheDocument()
    expect(
      within(fleet).getByRole("img", {
        name: "Sağlık: Sağlıklı 4, Yanıt vermiyor 1, Sağlıksız 1, Ölçülmedi 1",
      })
    ).toBeInTheDocument()
    expect(within(fleet).getByText("1.5.2")).toBeInTheDocument()
    expect(
      within(fleet).getByRole("link", { name: "2 mağaza hedef sürümünde değil" })
    ).toBeInTheDocument()
    expect(within(fleet).getByText(/Ege Seramik · /)).toBeInTheDocument()
  })

  it("groups the shops that need someone by reason, worst first, with the reason in words", async () => {
    controlPlane(BOARD, FLEET)
    renderAs(<DashboardPage />, "operator")
    await screen.findByRole("heading", { name: "Dikkat isteyen mağazalar" })
    const attention = card("Dikkat isteyen mağazalar")
    const reasons = within(attention)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent)
    expect(reasons).toEqual([
      "Sağlığı iyi değil",
      "Son işlemi başarısız",
      "Rapor göndermiyor",
      "Ödemesi gecikmiş",
      "Son yedeği alınamadı",
      "Hedef sürümünde değil",
      "Kurulum listesi eksik",
    ])
    expect(within(attention).getByRole("link", { name: "My L'arte" })).toBeInTheDocument()
    expect(
      within(attention).getByText(/Veritabanı şemasının kurulumu süre sınırını aştı/)
    ).toBeInTheDocument()
    expect(
      within(attention).getByText(new RegExp(money(50_000).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    ).toBeInTheDocument()
  })

  it("shows the runs under way with their step to who runs shops, and none to a reader", async () => {
    const sent = controlPlane(BOARD, FLEET)
    renderAs(<DashboardPage />, "operator")
    const ops = card(
      await screen.findByRole("heading", { name: "İşlemler" }).then(() => "İşlemler")
    )
    expect(within(ops).getByText("Kuzey Bıçakçılık")).toBeInTheDocument()
    expect(within(ops).getByText("Sürüm yükseltme sürüyor")).toBeInTheDocument()
    expect(within(ops).getByText(/3\/7 adım/)).toBeInTheDocument()
    expect(sent.some((call) => call.path === "/admin/cp/operations")).toBe(true)
    vi.unstubAllGlobals()

    const read = controlPlane(BOARD, FLEET)
    renderAs(<DashboardPage />, "readonly")
    await screen.findAllByRole("heading", { name: "Filo" })
    expect(read.some((call) => call.path === "/admin/cp/operations")).toBe(false)
  })

  it("says calmly that nothing needs attention when the fleet is well", async () => {
    controlPlane(EMPTY_HEALTH, CALM, {
      ...OPS,
      running: [],
      failed: [],
      counts: { running: 0, failed_7d: 0 },
    })
    renderAs(<DashboardPage />, "owner")
    expect(await screen.findByText("Dikkat isteyen bir şey yok.")).toBeInTheDocument()
    expect(screen.getByText("Şu an süren işlem yok.")).toBeInTheDocument()
  })

  it("offers the first shop when there is none", async () => {
    controlPlane(EMPTY, { ...CALM, live: 0 })
    renderAs(<DashboardPage />, "owner")
    expect(await screen.findByRole("heading", { name: "Henüz mağaza yok" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Yeni mağaza" })).toBeInTheDocument()
  })
})

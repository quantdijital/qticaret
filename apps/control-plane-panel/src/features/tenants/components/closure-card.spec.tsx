import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { TenantStatus } from "@qticaret/types/control-plane"
import { StepUpHost } from "@/components/layout/step-up-host"
import { SetupTab } from "@/features/provisioning/components/setup-tab"
import type { ProvisioningState } from "@/features/provisioning/api"
import type { Closure, TenantDetail } from "@/features/tenants/api"
import { closureView } from "@/features/tenants/closure"
import { STEP_UP_HEADER, forgetStepUp } from "@/lib/step-up"
import { refusal, stubApi } from "@/test/api"
import type { Answer, Sent } from "@/test/api"
import { renderAs } from "@/test/member"
import { SECTOR_PACKS } from "@/test/sector-packs"
import { SHOP } from "@/test/shops"

vi.mock("@tanstack/react-router", () => import("@/test/router-mock"))

const BASE = "/admin/cp/tenants/ten_kahve"
const PROOF = {
  step_up: { token: "proof-1", expires_at: new Date(Date.now() + 300_000).toISOString() },
}
const NOW = new Date("2026-11-29T12:00:00.000Z")
const IDLE: ProvisioningState = { provisioner: "local", latest: null, runs: [] }
const OPEN: Closure = { closed_at: null, retain_until: null, purged_at: null, removable: false }

const shopIn = (status: TenantStatus, closure: Partial<Closure> = {}): TenantDetail => ({
  ...SHOP,
  tenant: { ...SHOP.tenant, status },
  closure: { ...OPEN, ...closure },
})

const RUN = {
  id: "prun_1",
  kind: "close",
  status: "running",
  provider: "local",
  requested_by: null,
  port: 9201,
  error_code: null,
  started_at: NOW.toISOString(),
  finished_at: null,
}

function controlPlane(answer: Answer | null = null) {
  return (call: Sent): Answer => {
    if (call.path === `${BASE}/provisioning` && call.method === "GET") {
      return { status: 200, body: IDLE }
    }
    if (call.path === "/admin/cp/sector-packs") {
      return { status: 200, body: SECTOR_PACKS }
    }
    if (call.path === "/admin/cp/me/step-up") {
      return { status: 200, body: PROOF }
    }
    if (/\/(close|reopen|remove-setup|purge)$/.test(call.path)) {
      if (!call.headers[STEP_UP_HEADER]) {
        return refusal(428, "cp.step_up_required")
      }
      return answer ?? { status: 202, body: { run: RUN } }
    }
    return { status: 200, body: {} }
  }
}

const tab = (shop: TenantDetail, role: Parameters<typeof renderAs>[1] = "owner") =>
  renderAs(
    <>
      <SetupTab shop={shop} />
      <StepUpHost />
    </>,
    role
  )

async function proveWithCode() {
  await userEvent.type(await screen.findByLabelText("Doğrulama kodu"), "123456")
  await userEvent.click(screen.getByRole("button", { name: "Doğrula" }))
}

describe("what the closing card offers (F16.11)", () => {
  it("closes a shop that runs, finishes one left closing", () => {
    expect(closureView(shopIn("active"), IDLE, NOW).actions).toEqual([
      { action: "close", enabled: true },
    ])
    expect(closureView(shopIn("closing"), IDLE, NOW).description).toBe("closure.describe.closing")
  })

  it("removes only a setup that never went live", () => {
    expect(closureView(shopIn("provisioning", { removable: true }), IDLE, NOW).actions).toEqual([
      { action: "remove-setup", enabled: true },
    ])
    const live = closureView(shopIn("provisioning"), IDLE, NOW)
    expect(live.actions).toEqual([{ action: "remove-setup", enabled: false }])
    expect(live.notes).toContainEqual({ key: "closure.notes.wentLive" })
  })

  it("opens the deletion on its day and says the day before it", () => {
    const until = "2036-11-29T12:00:00.000Z"
    const kept = closureView(
      shopIn("closed", { closed_at: NOW.toISOString(), retain_until: until }),
      IDLE,
      NOW
    )
    expect(kept.actions).toEqual([
      { action: "reopen", enabled: true },
      { action: "purge", enabled: false },
    ])
    expect(kept.notes).toContainEqual({ key: "closure.notes.purgeOpens", date: until })
    const due = closureView(shopIn("closed", { retain_until: NOW.toISOString() }), IDLE, NOW)
    expect(due.actions).toContainEqual({ action: "purge", enabled: true })
  })

  it("offers nothing but the runbook once the data is gone; nothing while a run goes or with no provisioner", () => {
    const gone = closureView(shopIn("closed", { purged_at: NOW.toISOString() }), IDLE, NOW)
    expect(gone.actions).toEqual([])
    expect(gone.runbook).toBe(true)
    const halfway = closureView(
      shopIn("closed", { purged_at: NOW.toISOString() }),
      {
        ...IDLE,
        latest: { ...RUN, kind: "purge", status: "failed" },
      },
      NOW
    )
    expect(halfway.actions).toEqual([{ action: "purge", enabled: true }])
    const busy = closureView(
      shopIn("active"),
      { ...IDLE, latest: { ...RUN, steps: [] } as ProvisioningState["latest"] },
      NOW
    )
    expect(busy.actions).toEqual([{ action: "close", enabled: false }])
    const none = closureView(shopIn("active"), { ...IDLE, provisioner: null }, NOW)
    expect(none.actions).toEqual([{ action: "close", enabled: false }])
  })
})

describe("the closing card on the setup tab (F16.11)", () => {
  beforeEach(() => {
    forgetStepUp()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("is the owner's alone", async () => {
    stubApi(controlPlane())
    tab(shopIn("active"), "operator")
    await screen.findByRole("button", { name: "Durdur" })
    expect(screen.queryByRole("button", { name: "Mağazayı kapat" })).not.toBeInTheDocument()
  })

  it("closes only with the shop's address typed and a reason, behind a step-up", async () => {
    const sent = stubApi(controlPlane())
    tab(shopIn("active"))
    await userEvent.click(await screen.findByRole("button", { name: "Mağazayı kapat" }))
    const dialog = await screen.findByRole("dialog", { name: "Mağazayı kapat" })
    const submit = within(dialog).getByRole("button", { name: "Mağazayı kapat" })
    const address = within(dialog).getByLabelText(/Onaylamak için mağaza adresini yazın/)
    expect(address).toHaveAttribute("placeholder", "kahveduragi")
    const reason = within(dialog).getByLabelText("Gerekçe")
    expect(reason).toHaveAttribute("placeholder", expect.stringMatching(/^Örn\./))
    await userEvent.type(address, "kahve")
    await userEvent.type(reason, "Sözleşme bitti")
    expect(submit).toBeDisabled()
    await userEvent.type(address, "duragi")
    expect(submit).toBeEnabled()
    await userEvent.click(submit)
    await proveWithCode()

    const closes = sent.filter((call) => call.path === `${BASE}/close`)
    expect(closes.map((call) => call.headers[STEP_UP_HEADER])).toEqual([undefined, "proof-1"])
    expect(closes[1]?.body).toEqual({ confirm: "kahveduragi", reason: "Sözleşme bitti" })
  })

  it("says why a reopening was refused and that a restore is an engineer's", async () => {
    stubApi(controlPlane(refusal(409, "cp.reopen_needs_restore")))
    tab(shopIn("closed", { retain_until: "2036-11-29T12:00:00.000Z" }))
    expect(await screen.findByText(/bunu bir mühendis sunucuda yapar/)).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /runbook|geri yükleme/i })).toBeNull()
    expect(screen.getByRole("button", { name: "Kalıcı sil" })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: "Yeniden aç" }))
    const dialog = await screen.findByRole("dialog", { name: "Mağazayı yeniden aç" })
    await userEvent.type(within(dialog).getByLabelText("Gerekçe"), "Geri döndü")
    await userEvent.click(within(dialog).getByRole("button", { name: "Yeniden aç" }))
    await proveWithCode()
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Mağazanın verisi burada değil"
    )
  })
})

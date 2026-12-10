import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { TenantStatus } from "@qticaret/types/control-plane"
import { StepUpHost } from "@/components/layout/step-up-host"
import type { ProvisioningState } from "@/features/provisioning/api"
import type { Closure, TenantDetail } from "@/features/tenants/api"
import { closureView } from "@/features/tenants/closure"
import { STEP_UP_HEADER, forgetStepUp } from "@/lib/step-up"
import { refusal, stubApi } from "@/test/api"
import type { Answer, Sent } from "@/test/api"
import { renderAs } from "@/test/member"
import { SHOP } from "@/test/shops"
import { DangerMenu } from "./danger-menu"
import { ReopenAction } from "./reopen-action"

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

const header = (shop: TenantDetail, role: Parameters<typeof renderAs>[1] = "owner") =>
  renderAs(
    <>
      <ReopenAction shop={shop} />
      <DangerMenu shop={shop} onSuspend={vi.fn()} />
      <StepUpHost />
    </>,
    role
  )

const openMenu = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Tehlikeli işlemler" }))
}

async function proveWithCode() {
  await userEvent.type(await screen.findByLabelText("Doğrulama kodu"), "123456")
  await userEvent.click(screen.getByRole("button", { name: "Doğrula" }))
}

describe("what the closing offers (F16.11)", () => {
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

describe("the risky actions in one header menu (stage two, F16.11)", () => {
  beforeEach(() => {
    forgetStepUp()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("offers the operator the suspension only; the closing is the owner's", async () => {
    stubApi(controlPlane())
    header(shopIn("active"), "operator")
    await openMenu()
    expect(await screen.findByRole("menuitem", { name: "Askıya al" })).toBeInTheDocument()
    expect(screen.queryByRole("menuitem", { name: "Mağazayı kapat" })).not.toBeInTheDocument()
  })

  it("offers finance and readers no menu at all", () => {
    for (const role of ["finance", "readonly"] as const) {
      stubApi(controlPlane())
      const view = header(shopIn("active"), role)
      expect(screen.queryByRole("button", { name: "Tehlikeli işlemler" })).toBeNull()
      view.unmount()
      vi.unstubAllGlobals()
    }
  })

  it("closes only with the shop's address typed and a reason, in a red dialog, behind a step-up", async () => {
    const sent = stubApi(controlPlane())
    header(shopIn("active"))
    await openMenu()
    await userEvent.click(await screen.findByRole("menuitem", { name: "Mağazayı kapat" }))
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

  it("holds the deletion back until its day, and says why a reopening was refused", async () => {
    stubApi(controlPlane(refusal(409, "cp.reopen_needs_restore")))
    header(shopIn("closed", { retain_until: "2036-11-29T12:00:00.000Z" }))
    await openMenu()
    expect(await screen.findByRole("menuitem", { name: "Kalıcı sil" })).toHaveAttribute(
      "aria-disabled",
      "true"
    )
    expect(screen.getByText(/Kalıcı silme .* tarihinde açılır/)).toBeInTheDocument()
    await userEvent.keyboard("{Escape}")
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

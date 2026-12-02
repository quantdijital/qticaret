import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { StepUpHost } from "@/components/layout/step-up-host"
import type { ProvisioningState, ShopImages } from "@/features/provisioning/api"
import { VersionTab } from "@/features/releases/components/version-tab"
import type { TenantDetail } from "@/features/tenants/api"
import { STEP_UP_HEADER, forgetStepUp } from "@/lib/step-up"
import { refusal, stubApi } from "@/test/api"
import type { Answer, Sent } from "@/test/api"
import { renderAs } from "@/test/member"
import { routerState } from "@/test/router-mock"
import { SET_UP, run, state } from "@/test/runs"
import { SHOP } from "@/test/shops"

vi.mock("@tanstack/react-router", () => import("@/test/router-mock"))

const PROOF = {
  step_up: { token: "proof-1", expires_at: new Date(Date.now() + 300_000).toISOString() },
}
// Stand-in image ids: one letter repeated
const id = (c: string) => `sha256:${c.repeat(64)}`

const ACTIVE: TenantDetail = {
  ...SHOP,
  tenant: { ...SHOP.tenant, status: "active" },
  version: { reported: null, target: null, matches: null },
  backup: null,
}

const IMAGES: ShopImages = {
  current: {
    backend: { ref: "registry.internal/qt/backend:1.5.0", id: id("c") },
    storefront: { ref: "registry.internal/qt/storefront:1.5.0", id: id("d") },
    version: "1.5.0",
    commit: "1234567abc",
  },
  previous: {
    backend: { ref: "registry.internal/qt/backend:1.4.0", id: id("a") },
    storefront: { ref: "registry.internal/qt/storefront:1.4.0", id: id("b") },
    version: "1.4.0",
    commit: "8a128bbe0c3d",
  },
  started_at: "2026-12-01T10:00:00.000Z",
  run_id: "prun_up",
}

const docker = (images: ShopImages | null): ProvisioningState => ({
  ...state(SET_UP),
  provisioner: "docker",
  images,
})

const answer =
  (provisioning: ProvisioningState) =>
  (call: Sent): Answer => {
    if (call.path.endsWith("/provisioning") && call.method === "GET") {
      return { status: 200, body: provisioning }
    }
    if (call.path === "/admin/cp/me/step-up") {
      return { status: 200, body: PROOF }
    }
    if (call.method === "POST") {
      if (!call.headers[STEP_UP_HEADER]) {
        return refusal(428, "cp.step_up_required")
      }
      return {
        status: 202,
        body: { run: run({ kind: "rollback", status: "running", finished_at: null }) },
      }
    }
    return { status: 200, body: {} }
  }

const tab = (shop: TenantDetail) =>
  renderAs(
    <>
      <VersionTab shop={shop} />
      <StepUpHost />
    </>,
    "operator"
  )

describe("a shop's images and its rollback (F16)", () => {
  beforeEach(() => {
    forgetStepUp()
    routerState.search = {}
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows what the shop runs and ran before, and rolls back behind a confirmation and a step-up", async () => {
    const sent = stubApi(answer(docker(IMAGES)))
    tab(ACTIVE)

    expect(await screen.findByText("1.5.0 · cccccccccccc")).toBeInTheDocument()
    expect(screen.getByText("1.4.0 · aaaaaaaaaaaa")).toBeInTheDocument()
    expect(screen.getByText("dddddddddddd")).toBeInTheDocument()
    expect(screen.getByText(/eski sürümle çalışmaya devam eder/)).toBeInTheDocument()

    const button = screen.getByRole("button", { name: "Önceki sürüme dön" })
    await waitFor(() => {
      expect(button).toBeEnabled()
    })
    await userEvent.click(button)
    const dialog = await screen.findByRole("alertdialog")
    // What it does and what it does not: release packages only, a restore is an engineer's
    expect(within(dialog).getByText(/1\.4\.0 sürümünün paketleriyle/)).toBeInTheDocument()
    expect(within(dialog).getByText(/veritabanı geri yüklenmez/)).toBeInTheDocument()
    expect(within(dialog).getByText(/bir mühendisin işidir/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole("button", { name: "Önceki sürüme dön" }))
    await userEvent.type(await screen.findByLabelText("Doğrulama kodu"), "123456")
    await userEvent.click(screen.getByRole("button", { name: "Doğrula" }))
    await waitFor(() => {
      expect(
        sent.some(
          (call) =>
            call.method === "POST" &&
            call.path.endsWith("/provisioning/rollback") &&
            call.headers[STEP_UP_HEADER] === "proof-1"
        )
      ).toBe(true)
    })
  })

  it("offers no rollback without previous images, and no image rows where shops are no images", async () => {
    stubApi(answer(docker({ ...IMAGES, previous: null })))
    const { unmount } = tab(ACTIVE)
    expect(await screen.findByText("Dönülecek önceki sürüm paketi yok.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Önceki sürüme dön" })).toBeDisabled()
    const card = screen.getByRole("heading", { name: "Sürüm yükseltme" }).closest("section")
    if (!(card instanceof HTMLElement)) {
      throw new Error("no card around the heading")
    }
    expect(within(card).getByText("Yok")).toBeInTheDocument()
    unmount()

    stubApi(answer(state(SET_UP)))
    tab(ACTIVE)
    expect(await screen.findByRole("button", { name: "Sürümü yükselt" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Önceki sürüme dön" })).toBeNull()
    expect(screen.queryByText("Çalışan sürüm paketi")).toBeNull()
  })
})

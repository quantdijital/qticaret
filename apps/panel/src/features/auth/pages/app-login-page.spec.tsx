import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { StrictMode } from "react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { stashHandoff } from "@/lib/app/handoff"
import { AppLoginPage } from "./app-login-page"

const HANDOFF = `qth1.${"a".repeat(43)}`
const shop = { code: "demo", name: "Demo Mağaza", panel_url: "https://demo.example" }

const redeem = vi.hoisted(() => vi.fn())
const navigate = vi.hoisted(() => vi.fn())

vi.mock("@/features/auth/api/app-login", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  appRedeemHandoff: redeem,
}))
vi.mock("@/lib/connection", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  currentAppShop: () => shop,
}))
vi.mock("@/lib/sdk", () => ({ sdk: { auth: { mfa: {} }, client: { fetch: vi.fn() } } }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
  useNavigate: () => navigate,
  useSearch: () => ({}),
}))

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <AppLoginPage />
      </QueryClientProvider>
    </StrictMode>
  )
}

describe("AppLoginPage", () => {
  afterEach(() => {
    redeem.mockReset()
    navigate.mockReset()
    window.sessionStorage.clear()
  })

  it("redeems the entry gate's handoff once and goes in", async () => {
    stashHandoff("demo", HANDOFF, false)
    redeem.mockResolvedValue(null)
    renderPage()

    expect(screen.getByRole("status")).toHaveTextContent("Giriş yapılıyor")
    await vi.waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: "/" })
    })
    expect(redeem).toHaveBeenCalledTimes(1)
    expect(redeem).toHaveBeenCalledWith(HANDOFF)
  })

  it("asks the 2FA code next when the shop wants one", async () => {
    stashHandoff("demo", `qth1.${"m".repeat(43)}`, true)
    redeem.mockResolvedValue({ id: "ch_1", methods: ["totp"] })
    renderPage()

    expect(await screen.findByText("Doğrulama kodu")).toBeInTheDocument()
    expect(screen.queryByLabelText("Şifre")).not.toBeInTheDocument()
    expect(navigate).not.toHaveBeenCalled()
  })

  it("asks the password again when the handoff is no longer good", async () => {
    stashHandoff("demo", `qth1.${"x".repeat(43)}`, false)
    redeem.mockRejectedValue(Object.assign(new Error(""), { status: 401 }))
    renderPage()

    expect(await screen.findByText(/Giriş süresi doldu/)).toBeInTheDocument()
    expect(screen.getByLabelText("Şifre")).toBeInTheDocument()
    expect(screen.getByText("Demo Mağaza")).toBeInTheDocument()
  })

  it("shows the shop's own sign-in without a handoff", () => {
    renderPage()
    expect(redeem).not.toHaveBeenCalled()
    expect(screen.getByLabelText("Şifre")).toBeInTheDocument()
    expect(screen.queryByText(/Giriş süresi doldu/)).not.toBeInTheDocument()
  })
})

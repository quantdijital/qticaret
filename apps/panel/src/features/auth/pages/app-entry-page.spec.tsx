import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { MockInstance } from "vitest"
import "@/lib/i18n"
import { takeHandoff } from "@/lib/app/handoff"
import { selectedShop } from "@/lib/app/shops"
import { appRestart } from "@/lib/app/switch"
import { AppEntryPage } from "./app-entry-page"

const HANDOFF_A = `qth1.${"a".repeat(43)}`
const HANDOFF_B = `qth1.${"b".repeat(43)}`
const shop = (code: string, handoff: string, mfa = false) => ({
  code,
  name: `Shop ${code}`,
  panel_url: `https://${code}.example`,
  handoff,
  mfa_required: mfa,
})

function gate(status: number, body: unknown) {
  const fetch = vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))
  vi.stubGlobal("fetch", fetch)
  return fetch
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AppEntryPage />
    </QueryClientProvider>
  )
}

async function signIn(password = "secret") {
  await userEvent.type(screen.getByLabelText("E-posta"), "Deniz@Example.com")
  await userEvent.type(screen.getByLabelText("Şifre"), password)
  await userEvent.click(screen.getByRole("button", { name: "Giriş yap" }))
}

describe("AppEntryPage", () => {
  let restart: MockInstance<() => void>

  beforeEach(() => {
    vi.stubEnv("VITE_APP_ENTRY_URL", "https://cp.example")
    restart = vi.spyOn(appRestart, "go").mockImplementation(() => undefined)
  })

  afterEach(() => {
    restart.mockRestore()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    window.localStorage.clear()
    window.sessionStorage.clear()
  })

  it("asks only the e-mail and password, never a code", () => {
    renderPage()
    expect(screen.getByLabelText("E-posta")).toHaveAttribute("autocomplete", "username")
    expect(screen.getByLabelText("Şifre")).toHaveAttribute("autocomplete", "current-password")
    expect(screen.queryByText(/kod/i)).not.toBeInTheDocument()
  })

  it("enters the one shop the password opened, without asking", async () => {
    const fetch = gate(200, { shops: [shop("demo", HANDOFF_A, true)] })
    renderPage()
    await signIn()

    await vi.waitFor(() => {
      expect(restart).toHaveBeenCalledTimes(1)
    })
    expect(
      JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    ).toEqual({ email: "deniz@example.com", password: "secret" })
    expect(selectedShop()?.code).toBe("demo")
    expect(screen.queryByText("Mağaza seçin")).not.toBeInTheDocument()
    expect(takeHandoff("demo")).toEqual({ handoff: HANDOFF_A, mfaRequired: true })
  })

  it("lists the shops when the password opened several, and enters only the one tapped", async () => {
    gate(200, { shops: [shop("one", HANDOFF_A), shop("two", HANDOFF_B)] })
    renderPage()
    await signIn()

    expect(await screen.findByText("Mağaza seçin")).toBeInTheDocument()
    expect(restart).not.toHaveBeenCalled()
    expect(selectedShop()).toBeNull()

    await userEvent.click(screen.getByRole("button", { name: /Shop two/ }))
    expect(restart).toHaveBeenCalledTimes(1)
    expect(selectedShop()?.code).toBe("two")
    expect(takeHandoff("two")).toEqual({ handoff: HANDOFF_B, mfaRequired: false })
  })

  it("says the e-mail or password is wrong on the gate's one failure", async () => {
    gate(401, { type: "unauthorized", message: "cp.app_entry_sign_in_failed" })
    renderPage()
    await signIn("wrong")

    expect(await screen.findByRole("alert")).toHaveTextContent("E-posta ya da şifre hatalı.")
    expect(restart).not.toHaveBeenCalled()
  })

  it("asks to wait when the gate is rate limited", async () => {
    gate(429, { message: "rate_limited" })
    renderPage()
    await signIn()

    expect(await screen.findByRole("alert")).toHaveTextContent("Çok fazla deneme")
  })
})

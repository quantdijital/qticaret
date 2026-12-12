import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { aiCreditsQuery } from "@/features/ai/api/credits"
import type { AiCreditsAnswer, AiCreditsWallet } from "@/features/ai/api/credits"
import { ChatCreditsOut } from "@/features/chat/components/chat-credits-out"
import { AiCreditsLeft } from "./ai-credits-left"

const staff: { role: string } = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({
  sdk: { client: { fetch: vi.fn(() => new Promise(() => undefined)) } },
}))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff }))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}))

const wallet = (plan: number, purchased: number): AiCreditsWallet => ({
  available: true,
  plan: { remaining: plan, renews_on: "2027-01-01" },
  purchased: { remaining: purchased, expires_on: null },
  daily: { cap: 300, remaining: 300 },
  tasks: { assistant: 3 },
  packs: [{ id: "p1", name: "Küçük", credits: 500, amount: 10_000, currency: "TRY" }],
  pending_order: null,
})

function renderWith(ui: ReactNode, answer: AiCreditsAnswer) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  client.setQueryData(aiCreditsQuery().queryKey, answer)
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe("credits where AI is used (2026-12-03)", () => {
  beforeEach(() => {
    staff.role = "owner"
  })

  it("the chat's header: the month's and the topped-up credits together, linked to the settings", () => {
    renderWith(<AiCreditsLeft />, wallet(120, 30))
    const link = screen.getByRole("link", { name: "Kalan yapay zekâ kredisi: 150" })
    expect(link).toHaveAttribute("href", "/extensions/$id")
    expect(link).toHaveTextContent("150 kredi")
  })

  it("nothing for a role that does not read the wallet, nor without the credits", () => {
    staff.role = "operations"
    renderWith(<AiCreditsLeft />, wallet(120, 0))
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("out of credits in the chat: the owner tops up in place, anyone else tells the owner", () => {
    renderWith(<ChatCreditsOut className="" textClassName="" />, wallet(0, 0))
    expect(screen.getByRole("alert")).toHaveTextContent("kredisi bitti")
    expect(screen.getByRole("button", { name: "Kredi yükle" })).toBeInTheDocument()
  })

  it("out of credits, not the owner: no top-up", () => {
    staff.role = "admin"
    renderWith(<ChatCreditsOut className="" textClassName="" />, wallet(0, 0))
    expect(screen.queryByRole("button", { name: "Kredi yükle" })).toBeNull()
    expect(screen.getByText("Mağaza sahibine haber verin.")).toBeInTheDocument()
  })
})

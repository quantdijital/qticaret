import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { EmailCreditsWallet } from "@/features/email-credits/api/email-credits"
import { renewsOn } from "@/features/email-credits/api/email-credits"
import { CreditsShort } from "./credits-short"
import { EmailCreditsCard } from "./email-credits-card"

const sdkFetch = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff }))

const PACK = {
  id: "email-10k",
  name: "10.000 <b>e-posta</b>",
  credits: 10_000,
  amount: 9_900,
  currency: "TRY",
}

const wallet = (changes: Partial<EmailCreditsWallet> = {}): EmailCreditsWallet => ({
  available: true,
  enforced: true,
  remaining: 1_500,
  plan_balance: 1_500,
  plan_allowance: 5_000,
  plan_period: "2026-11",
  purchased_balance: 0,
  used_this_month: 3_500,
  packs: [PACK],
  pending_order: null,
  ...changes,
})

function renderCard(answer: unknown) {
  sdkFetch.mockImplementation((path: string) =>
    Promise.resolve(path === "/admin/messaging/email-credits" ? answer : { order: ORDER })
  )
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <EmailCreditsCard />
    </QueryClientProvider>
  )
}

const ORDER = {
  id: "aiord_01",
  pack: PACK,
  status: "pending",
  requested_at: "2026-11-30T10:00:00.000Z",
}
const card = () => screen.findByRole("heading", { name: "Pazarlama e-postası" })
const buy = () => screen.queryByRole("button", { name: "Ek paket al" })
const beat = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  sdkFetch.mockReset()
  staff.role = "owner"
})

describe("EmailCreditsCard (docs/27 M2)", () => {
  it("says what is left of the month's allowance, with a bar and the renewal day", async () => {
    renderCard(wallet())
    await card()
    expect(screen.getByText("Bu ay 1.500 / 5.000 kaldı")).toBeInTheDocument()
    expect(screen.getByText(/1 Ara 2026 tarihinde yenilenir/)).toBeInTheDocument()
    const bar = screen.getByRole("progressbar", { name: "Aylık pazarlama e-postası hakkı" })
    expect(bar).toHaveAttribute("aria-valuenow", "30")
    expect(buy()?.className).not.toMatch(/bg-primary/)
  })

  it("says the bought e-mails beside the allowance", async () => {
    renderCard(wallet({ purchased_balance: 10_000, remaining: 11_500 }))
    await card()
    expect(screen.getByText("Satın alınan: 10.000 e-posta (süresiz)")).toBeInTheDocument()
  })

  it("says them used up, Ek paket al the card's main action", async () => {
    renderCard(wallet({ remaining: 0, plan_balance: 0, used_this_month: 5_000 }))
    await card()
    expect(screen.getByText(/Pazarlama e-postası hakkınız bitti/)).toBeInTheDocument()
    expect(buy()?.className).toMatch(/bg-primary/)
  })

  it("draws nothing where the credits stop nothing, or cannot be read", async () => {
    const first = renderCard(wallet({ enforced: false }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith("/admin/messaging/email-credits")
    })
    await beat()
    expect(first.container).toBeEmptyDOMElement()
    first.unmount()
    const second = renderCard({ available: false })
    await beat()
    expect(second.container).toBeEmptyDOMElement()
  })

  it("asks nothing for a role other than owner and admin", async () => {
    staff.role = "operations"
    const { container } = renderCard(wallet())
    await beat()
    expect(container).toBeEmptyDOMElement()
    expect(sdkFetch).not.toHaveBeenCalled()
  })

  it("shows an admin the numbers but never Ek paket al", async () => {
    staff.role = "admin"
    renderCard(wallet())
    await card()
    expect(screen.getByText("Bu ay 1.500 / 5.000 kaldı")).toBeInTheDocument()
    expect(buy()).toBeNull()
  })

  it("says an open request with its pack and price, and hides Ek paket al", async () => {
    renderCard(wallet({ pending_order: ORDER }))
    await card()
    expect(screen.getByText(/Paket talebiniz alındı/)).toBeInTheDocument()
    expect(screen.getByText(/10.000 e-posta, ₺99,00/)).toBeInTheDocument()
    expect(buy()).toBeNull()
  })

  it("sends the picked pack's id alone, the packs as plain text, Vazgeç red", async () => {
    renderCard(wallet())
    await card()
    const user = userEvent.setup()
    await user.click(screen.getByRole("button", { name: "Ek paket al" }))
    const box = await screen.findByRole("dialog", { name: "Ek pazarlama e-postası paketi" })
    expect(within(box).getByText("10.000 <b>e-posta</b>")).toBeInTheDocument()
    expect(within(box).getByText("₺99,00")).toBeInTheDocument()
    expect(within(box).getByRole("button", { name: "Vazgeç" }).className).toMatch(/destructive/)
    await user.click(within(box).getByRole("button", { name: "Talep gönder" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith("/admin/messaging/email-credits/orders", {
        method: "POST",
        body: { pack_id: "email-10k" },
      })
    })
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
  })
})

describe("CreditsShort (the scheduling warning)", () => {
  it("warns when the audience is past the e-mails left", () => {
    render(<CreditsShort credits={{ enforced: true, remaining: 1_500, short: 2_500 }} />)
    expect(screen.getByRole("status")).toHaveTextContent(
      "Kitle kalan haktan 2.500 kişi fazla (kalan 1.500)."
    )
  })

  it("says nothing when they fit, stop nothing or are unread", () => {
    const { container, rerender } = render(
      <CreditsShort credits={{ enforced: true, remaining: 1_500, short: 0 }} />
    )
    expect(container).toBeEmptyDOMElement()
    rerender(<CreditsShort credits={{ enforced: false, remaining: 0, short: 900 }} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<CreditsShort credits={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("renewsOn", () => {
  it("is the first of the next month, December turning the year", () => {
    expect(renewsOn("2026-11")).toBe("2026-12-01")
    expect(renewsOn("2026-12")).toBe("2027-01-01")
  })
})

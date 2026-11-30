import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { setReauthAsker } from "@/lib/reauth"
import type { EmailForwarding } from "@/features/email-forwarding/api/email-forwarding"
import { EmailForwardingCard } from "./email-forwarding-card"

const sdkFetch = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ role: "owner" }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: sdkFetch } } }))
vi.mock("@/features/auth/api/staff", () => ({ useStaff: () => staff }))

const PATH = "/admin/messaging/email-forwarding"

const forwarding = (changes: Partial<EmailForwarding> = {}): EmailForwarding => ({
  domain: "magaza.com",
  sender_ready: true,
  mx: {
    state: "ours",
    records: [
      { type: "MX", name: "magaza.com", value: "10 inbound-smtp.eu-central-1.amazonaws.com" },
    ],
  },
  enabled: false,
  catch_all_target_id: null,
  targets: [
    { id: "emfwt_1", address_masked: "o***@gmail.com", status: "verified" },
    { id: "emfwt_2", address_masked: "y***@gmail.com", status: "pending" },
  ],
  routes: [{ id: "emfwr_1", local_part: "info", target_id: "emfwt_1" }],
  daily_cap: 200,
  forwarded_today: 4,
  ...changes,
})

function renderCard(answer: unknown) {
  sdkFetch.mockImplementation(() => Promise.resolve(answer))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <EmailForwardingCard />
    </QueryClientProvider>
  )
}

// The heading is drawn over the loading skeleton too; the description names
// the domain, so it appears only once the answer is in.
const card = () => screen.findByText(/magaza\.com adreslerine gelen e-postaları/)
const beat = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  sdkFetch.mockReset()
  staff.role = "owner"
})

afterEach(() => {
  setReauthAsker(null)
})

describe("EmailForwardingCard (docs/27 M6)", () => {
  it("lists the routes and targets masked, with today's count", async () => {
    renderCard({ available: true, forwarding: forwarding() })
    await card()
    expect(screen.getByText("info@magaza.com")).toBeInTheDocument()
    expect(screen.getAllByText("o***@gmail.com").length).toBeGreaterThan(0)
    expect(screen.getByText("Onay bekliyor")).toBeInTheDocument()
    expect(
      screen.getByText("Bugün 4 e-posta yönlendirildi (günlük sınır 200).")
    ).toBeInTheDocument()
  })

  it("shows a stopped target and why, with its code entry (PR #582 review O-1)", async () => {
    renderCard({
      available: true,
      forwarding: forwarding({
        targets: [
          { id: "emfwt_1", address_masked: "o***@gmail.com", status: "pending", stopped: "bounce" },
        ],
      }),
    })
    await card()
    expect(screen.getByText("Durduruldu")).toBeInTheDocument()
    expect(screen.getByText(/kalıcı olarak geri döndü; yönlendirme durduruldu/)).toBeInTheDocument()
    expect(screen.getByLabelText("Onay kodu")).toBeInTheDocument()
  })

  it("says we turned forwarding off, only while it is off (review O-2)", async () => {
    renderCard({ available: true, forwarding: forwarding({ auto_off: "complaints" }) })
    await card()
    expect(screen.getByRole("status")).toHaveTextContent(/istenmeyen e-posta şikâyeti/)
  })

  it("explains another provider's MX and shows the record when none is added", async () => {
    renderCard({
      available: true,
      forwarding: forwarding({ mx: { ...forwarding().mx, state: "other" } }),
    })
    await card()
    expect(screen.getByText("Başka sağlayıcıda")).toBeInTheDocument()
    expect(screen.getByText(/Google Workspace, Zoho/)).toBeInTheDocument()
  })

  it("shows the MX record to add while it is missing", async () => {
    renderCard({
      available: true,
      forwarding: forwarding({ mx: { ...forwarding().mx, state: "missing" } }),
    })
    await card()
    expect(screen.getByText("10 inbound-smtp.eu-central-1.amazonaws.com")).toBeInTheDocument()
  })

  it("sends a pending target's code, digits only", async () => {
    renderCard({ available: true, forwarding: forwarding() })
    await card()
    const field = screen.getByLabelText("Onay kodu")
    await userEvent.type(field, "12a3456")
    await userEvent.click(screen.getByRole("button", { name: "Onayla" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(PATH, {
        method: "POST",
        body: { action: "verify_target", target_id: "emfwt_2", code: "123456" },
      })
    })
  })

  it("adds a target address", async () => {
    renderCard({ available: true, forwarding: forwarding() })
    await card()
    await userEvent.type(screen.getByLabelText("Hedef adres"), "yeni@gmail.com")
    await userEvent.click(screen.getByRole("button", { name: "Ekle ve kod gönder" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(PATH, {
        method: "POST",
        body: { action: "add_target", address: "yeni@gmail.com" },
      })
    })
  })

  it("proves the owner again when the backend asks (review O6)", async () => {
    renderCard({ available: true, forwarding: forwarding() })
    await card()
    const asked = vi.fn()
    setReauthAsker((ask) => {
      asked()
      ask.answer({ method: "totp", secret: "654321" })
    })
    sdkFetch.mockImplementationOnce(() =>
      Promise.reject(Object.assign(new Error("staff.reauth_required"), { status: 428 }))
    )
    await userEvent.type(screen.getByLabelText("Hedef adres"), "yeni@gmail.com")
    await userEvent.click(screen.getByRole("button", { name: "Ekle ve kod gönder" }))
    await waitFor(() => {
      expect(sdkFetch).toHaveBeenCalledWith(PATH, {
        method: "POST",
        body: { action: "add_target", address: "yeni@gmail.com" },
        headers: { "x-reauth-method": "totp", "x-reauth-secret": "654321" },
      })
    })
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it("lets an admin read but not change", async () => {
    staff.role = "admin"
    renderCard({ available: true, forwarding: forwarding() })
    await card()
    expect(screen.queryByRole("button", { name: "Ekle ve kod gönder" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Sil" })).not.toBeInTheDocument()
    expect(screen.getByRole("switch")).toBeDisabled()
  })

  it("asks nothing for other roles and draws nothing when not offered", async () => {
    staff.role = "operations"
    renderCard({ available: true, forwarding: forwarding() })
    await beat()
    expect(sdkFetch).not.toHaveBeenCalled()
    expect(screen.queryByRole("heading", { name: "Yönlendirmeler" })).not.toBeInTheDocument()

    staff.role = "owner"
    renderCard({ available: true, forwarding: null })
    await beat()
    expect(screen.queryByRole("heading", { name: "Yönlendirmeler" })).not.toBeInTheDocument()
  })

  it("says the sender comes first", async () => {
    renderCard({ available: true, forwarding: forwarding({ sender_ready: false }) })
    await card()
    expect(screen.getByText(/önce gönderen alan adınızın DNS kayıtları/)).toBeInTheDocument()
    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
  })
})

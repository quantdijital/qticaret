import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import type { CustomerDetail } from "@/features/customers/api/customers"
import { CustomerMobile } from "./customer-mobile"

const fetchMock = vi.hoisted(() => vi.fn())
const staff = vi.hoisted(() => ({ edit: true }))

vi.mock("@/lib/sdk", () => ({ sdk: { client: { fetch: fetchMock } } }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/features/auth/api/staff", () => ({
  useCan: (capability: string) => capability !== "customers" || staff.edit,
}))
// The windows the rows open have their own specs
vi.mock("@/features/customers/components/customer-dialog", () => ({
  CustomerDialog: ({ open }: { open: boolean }) => (open ? <div role="dialog">edit</div> : null),
}))
vi.mock("@/features/customers/components/customer-address-dialog", () => ({
  CustomerAddressDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog">address</div> : null,
}))
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}))

const customer = {
  id: "cus_1",
  email: "ayse@example.com",
  first_name: "Ayşe",
  last_name: "Demir",
  phone: "+905324417281",
  company_name: null,
  has_account: true,
  created_at: "2025-03-14T10:00:00.000Z",
  addresses: [
    {
      id: "addr_1",
      address_name: "Ev",
      address_1: "Moda Cad. 41",
      address_2: null,
      postal_code: "34710",
      city: "Kadıköy",
      province: "İstanbul",
    },
  ],
} as unknown as CustomerDetail

const ANSWERS: Record<string, unknown> = {
  "/admin/customer-stats": {
    stats: [
      {
        customer_id: "cus_1",
        orders: 7,
        spent: "11840",
        average: "1691.43",
        last_order_at: "2026-12-10T10:00:00.000Z",
        city: "İstanbul",
      },
    ],
    currency_code: "try",
    capped: false,
  },
  "/admin/customers/cus_1/note": { note: { body: "" } },
  "/admin/customers/cus_1/billing-profile": { billing_profile: null },
  "/admin/customers/cus_1/messages": {
    messages: ["m1", "m2"].map((id) => ({
      id,
      template: "order_shipped",
      channel: "email",
      state: "sent",
      reason: null,
      to: "a***@example.com",
      at: "2026-12-10T10:00:00.000Z",
    })),
    limited: false,
  },
  "/admin/customers/cus_1/legacy-orders": { orders: [], count: 0 },
  "/admin/features": { features: [] },
  "/admin/order-board": {
    orders: [
      {
        id: "order_1",
        display_id: 1043,
        created_at: "2026-12-10T10:00:00.000Z",
        total: 2450,
        currency_code: "try",
        stage: "to_ship",
      },
    ],
    count: 7,
    counts: {},
    offset: 0,
    limit: 20,
    limited: false,
  },
}

function renderMobile() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <CustomerMobile customer={customer} />
    </QueryClientProvider>
  )
}

describe("a customer on a phone (spec §17)", () => {
  beforeEach(() => {
    staff.edit = true
    fetchMock.mockReset()
    fetchMock.mockImplementation((path: string) => Promise.resolve(ANSWERS[path] ?? {}))
  })

  it("leads with what they spent and one line of their numbers", async () => {
    renderMobile()
    expect(await screen.findByText("₺11.840,00")).toBeInTheDocument()
    expect(screen.getByText(/^7 sipariş · ortalama ₺1\.691,43 · son/)).toBeInTheDocument()
  })

  it("calls or writes to them with a tap", async () => {
    renderMobile()
    const contact = await screen.findByRole("region", { name: "İletişim" })
    expect(within(contact).getByRole("link", { name: /Telefon.*Ara/ })).toHaveAttribute(
      "href",
      "tel:+905324417281"
    )
    expect(within(contact).getByRole("link", { name: /E-posta.*Yaz/ })).toHaveAttribute(
      "href",
      "mailto:ayse@example.com"
    )
  })

  it("lists their orders as rows, then a row to all of them", async () => {
    renderMobile()
    const orders = await screen.findByRole("region", { name: "Siparişler" })
    expect(within(orders).getByRole("link", { name: /#1043/ })).toHaveAttribute(
      "href",
      "/orders/$id"
    )
    expect(within(orders).getByRole("link", { name: "Tüm siparişleri" })).toBeInTheDocument()
  })

  it("opens a record's own card in a sheet from its row", async () => {
    renderMobile()
    const records = await screen.findByRole("region", { name: "Kayıtlar" })
    await userEvent.click(within(records).getByRole("button", { name: /İletişim geçmişi/ }))
    expect(await screen.findByRole("dialog", { name: "İletişim geçmişi" })).toBeInTheDocument()
  })

  it("leaves out the edit rows for a role that may not change customers", async () => {
    staff.edit = false
    renderMobile()
    await screen.findByRole("region", { name: "İletişim" })
    expect(screen.queryByRole("button", { name: "Bilgileri düzenle" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Adres ekle" })).not.toBeInTheDocument()
  })
})

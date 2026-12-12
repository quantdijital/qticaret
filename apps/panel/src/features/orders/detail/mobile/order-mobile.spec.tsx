import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import type * as Router from "@tanstack/react-router"
import "@/lib/i18n"
import type { OrderDetail, OrderMoney } from "@/features/orders/api/orders"
import { OrderMobileItems, OrderMobilePayment } from "./order-mobile-money"
import { OrderMobileCustomer } from "./order-mobile-people"
import { OrderMobileSummary, orderSteps } from "./order-mobile-summary"

vi.mock("@/lib/sdk", () => ({
  sdk: { client: { fetch: () => Promise.resolve({ stats: [], currency_code: "try" }) } },
}))
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof Router>()),
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="#link" className={className}>
      {children}
    </a>
  ),
}))

const at = "2026-12-11T09:00:00.000Z"

function orderOf(more: Partial<Record<string, unknown>> = {}): OrderDetail {
  return {
    id: "order_1",
    display_id: 1047,
    status: "pending",
    created_at: at,
    currency_code: "try",
    email: "mehmet@ornek.com.tr",
    total: 860,
    tax_total: 143.33,
    discount_total: 0,
    original_item_total: 860,
    original_shipping_total: 0,
    metadata: null,
    customer: {
      id: "cus_1",
      first_name: "Mehmet",
      last_name: "Kaya",
      phone: "0532 418 27 06",
    },
    shipping_address: null,
    billing_address: null,
    shipping_methods: [{ name: "Aras Kargo" }],
    fulfillments: [],
    items: [
      {
        id: "item_1",
        title: "Şef Bıçağı 21 cm",
        subtitle: "Ceviz sap",
        quantity: 1,
        unit_price: 690,
        total: 690,
        variant_sku: "SB-21-C",
        thumbnail: null,
        product_id: "prod_1",
        metadata: null,
      },
      {
        id: "item_2",
        title: "Bileme Taşı 1000/6000",
        subtitle: null,
        quantity: 2,
        unit_price: 85,
        total: 170,
        variant_sku: "BT-1060",
        thumbnail: null,
        product_id: "prod_2",
        metadata: null,
      },
    ],
    payment_collections: [
      {
        amount: 860,
        status: "completed",
        captured_amount: 860,
        refunded_amount: 0,
        payments: [{ provider_id: "pp_paytr_paytr", captured_at: at, canceled_at: null }],
      },
    ],
    ...more,
  } as unknown as OrderDetail
}

const NO_MONEY = { error: null, refetch: () => undefined }

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>)
}

describe("the order's steps on a phone", () => {
  it("is paid and waits to be packed", () => {
    expect(orderSteps(orderOf(), "to_ship").map((step) => step.state)).toEqual([
      "done",
      "current",
      "todo",
      "todo",
    ])
  })

  it("counts a parcel made as packed, its shipping as the next step", () => {
    const order = orderOf({ fulfillments: [{ canceled_at: null, shipped_at: null }] })
    expect(orderSteps(order, "to_ship").map((step) => step.state)).toEqual([
      "done",
      "done",
      "current",
      "todo",
    ])
  })

  it("has no current step once cancelled", () => {
    const order = orderOf({ payment_collections: [] })
    expect(orderSteps(order, "canceled").some((step) => step.state === "current")).toBe(false)
  })
})

describe("OrderMobileSummary (prototype 03)", () => {
  it("shows the stage, the total, who · how · how many and the steps", () => {
    render(<OrderMobileSummary order={orderOf()} stage="to_ship" total={860} buyer="Mehmet Kaya" />)
    expect(screen.getByText("Hazırlanacak")).toBeInTheDocument()
    expect(screen.getByText(/860,00/)).toBeInTheDocument()
    expect(screen.getByText("Mehmet Kaya · PayTR · 3 ürün")).toBeInTheDocument()
    const steps = screen.getByRole("list", { name: "Adımlar" })
    expect(within(steps).getAllByRole("listitem")).toHaveLength(4)
    expect(within(steps).getByText("Hazırlandı").closest("li")).toHaveAttribute(
      "aria-current",
      "step"
    )
  })
})

describe("the order's sections on a phone", () => {
  it("lists what was bought with how many and the code", () => {
    render(<OrderMobileItems order={orderOf()} money={NO_MONEY} />)
    expect(screen.getByText("Şef Bıçağı 21 cm")).toBeInTheDocument()
    expect(screen.getByText("Ceviz sap · 1 adet · SB-21-C")).toBeInTheDocument()
    expect(screen.getByText("2 adet · BT-1060")).toBeInTheDocument()
  })

  it("adds the money up and says free shipping in words", () => {
    const money: OrderMoney = {
      currency_code: "try",
      lines: [],
      gross: "860.00",
      discount: "0.00",
      net: "860.00",
      items: { gross: "860.00", discount: "0.00", net: "860.00" },
      shipping: { gross: "0.00", discount: "0.00", net: "0.00" },
      credit: "0.00",
      paid: "860.00",
      refunded: "0.00",
      refundable: "860.00",
    }
    render(
      <OrderMobilePayment
        order={orderOf()}
        money={{ ...NO_MONEY, data: money }}
        hosted={undefined}
        invoice={<p>fatura</p>}
      />
    )
    expect(screen.getByText("Ara toplam")).toBeInTheDocument()
    expect(screen.getByText("Ücretsiz")).toBeInTheDocument()
    expect(screen.getByText("Ödendi")).toBeInTheDocument()
    expect(screen.getByText("fatura")).toBeInTheDocument()
  })

  it("opens the customer and calls their phone", () => {
    wrap(<OrderMobileCustomer order={orderOf()} buyer="Mehmet Kaya" />)
    expect(screen.getByText("Mehmet Kaya").closest("a")).toHaveAttribute("href", "#link")
    expect(screen.getByRole("link", { name: "Ara" })).toHaveAttribute("href", "tel:0532 418 27 06")
    expect(screen.getByRole("link", { name: "mehmet@ornek.com.tr" })).toHaveAttribute(
      "href",
      "mailto:mehmet@ornek.com.tr"
    )
  })
})

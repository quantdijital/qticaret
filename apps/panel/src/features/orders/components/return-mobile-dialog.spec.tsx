import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import type * as Router from "@tanstack/react-router"
import "@/lib/i18n"
import type { ReturnRequest } from "@/features/orders/api/returns"
import { ReturnQueueDialog } from "./return-queue-dialog"
import { returnSteps } from "./return-mobile-dialog"

const run = vi.hoisted(() => ({ approve: vi.fn(), reject: vi.fn(), label: vi.fn() }))

vi.mock("@qticaret/admin-ui/hooks/use-mobile", () => ({ useIsMobile: () => true }))
// The actions' own rules are return-actions' (and its spec's): here only where they stand
vi.mock("./return-actions", () => ({
  useReturnActionItems: () => ({
    busy: false,
    items: [
      { key: "approve", label: "Onayla", run: run.approve },
      { key: "reject", label: "Reddet", run: run.reject },
      { key: "label", label: "İade etiketi", run: run.label },
    ],
  }),
}))
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof Router>()),
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="#order" className={className}>
      {children}
    </a>
  ),
}))

const request = (more: Partial<ReturnRequest> = {}): ReturnRequest =>
  ({
    id: "ret_1",
    order_id: "order_1",
    order_display_id: 1039,
    kind: "return",
    exchange_items: null,
    difference: null,
    status: "requested",
    reason: "damaged",
    note: null,
    items: [{ line_item_id: "item_1", quantity: 2 }],
    decision_note: null,
    return_code: null,
    return_label_file_id: null,
    received_items: null,
    damaged_items: null,
    refused_items: null,
    refund_shipping: false,
    refund_amount: "1240.00",
    handed_over_at: null,
    received_at: null,
    refund_due_at: null,
    created_at: new Date().toISOString(),
    ...more,
  }) as unknown as ReturnRequest

describe("a return request's steps", () => {
  it("waits for the decision first", () => {
    expect(returnSteps(request()).map((step) => step.state)).toEqual([
      "done",
      "current",
      "todo",
      "todo",
    ])
  })

  it("ends a swap at received, and a turned-down request has no current step", () => {
    expect(returnSteps(request({ kind: "exchange", status: "approved" }))).toHaveLength(3)
    expect(
      returnSteps(request({ status: "rejected" })).some((step) => step.state === "current")
    ).toBe(false)
  })
})

describe("a return request on a phone", () => {
  it("opens as its own sheet: the money large, the first two actions at the foot", async () => {
    render(<ReturnQueueDialog request={request()} onClose={vi.fn()} onOpen={vi.fn()} />)
    const sheet = screen.getByRole("dialog")
    expect(within(sheet).getByText(/1\.240,00/)).toBeInTheDocument()
    expect(within(sheet).getByText(/2 adet/)).toBeInTheDocument()
    await userEvent.click(within(sheet).getByRole("button", { name: "Onayla" }))
    expect(run.approve).toHaveBeenCalledTimes(1)
    expect(within(sheet).getByRole("button", { name: "Reddet" })).toBeInTheDocument()
    // The rest behind "…"
    expect(within(sheet).queryByRole("button", { name: "İade etiketi" })).toBeNull()
    await userEvent.click(within(sheet).getByRole("button", { name: "İade talebi işlemleri" }))
    await userEvent.click(await screen.findByRole("button", { name: "İade etiketi" }))
    expect(run.label).toHaveBeenCalledTimes(1)
  })
})

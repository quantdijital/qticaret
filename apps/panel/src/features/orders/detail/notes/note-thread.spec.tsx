import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import "@/lib/i18n"
import { NoteThread } from "./note-thread"
import type { ShownNote } from "./note-thread"

const shop = { id: "shop", name: "Mağaza" }
const base = { author: shop, shop: true, deletable: false, sent_to_customer: null }

describe("the notes feed", () => {
  it("shows a machine's line as one quiet row that opens to all of it", async () => {
    const notes: ShownNote[] = [
      {
        ...base,
        id: "a",
        body: "PAYTR NOTIFICATION - Payment Accepted\n\nTotal Paid: ₺2.835",
        created_at: "2026-10-22T10:00:00Z",
        system: true,
      },
      {
        ...base,
        id: "b",
        body: "Hediye paketi yapıldı.",
        created_at: "2026-10-22T10:01:00Z",
        sent_to_customer: "sent",
      },
    ]
    render(<NoteThread notes={notes} />)

    const row = screen.getByRole("button", { name: /PAYTR NOTIFICATION - Payment Accepted/ })
    expect(row).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText(/Total Paid/)).toBeNull()
    await userEvent.click(row)
    expect(screen.getByText(/Total Paid/)).toBeInTheDocument()

    // The shop's own words under its name, the customer's copy said in words
    expect(screen.getByText("Mağaza")).toBeInTheDocument()
    expect(screen.getByText("Hediye paketi yapıldı.")).toBeInTheDocument()
    expect(screen.getByText("Müşteriye gönderildi")).toBeInTheDocument()
  })
})

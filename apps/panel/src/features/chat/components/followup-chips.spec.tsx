import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "@/lib/i18n"
import { messageOf } from "../api/read"
import { areChoices, choiceOf } from "../choices"
import { FollowupChips } from "./followup-chips"

const CHOICES = [
  "Kategori: Çakı · 42 ürün · Bıçaklar altında",
  "Koleksiyon: Çakı · 8 ürün",
  "Ürün: Av Bıçağı · SKU AB-1 · Taslak",
]

describe("the records a name fitted", () => {
  it("are read apart into type, name and what tells them apart", () => {
    expect(choiceOf(CHOICES[0] ?? "")).toEqual({
      type: "category",
      name: "Çakı",
      detail: "42 ürün · Bıçaklar altında",
    })
    expect(choiceOf("Brand: Acme")).toEqual({ type: "brand", name: "Acme", detail: "" })
    expect(choiceOf("Son 7 günde ne sattım?")).toBeNull()
    expect(areChoices(CHOICES)).toBe(true)
    expect(areChoices([CHOICES[0] ?? "", "Stoku azalanlar hangileri?"])).toBe(false)
    expect(areChoices([CHOICES[0] ?? ""])).toBe(false)
  })

  it("are offered as labelled buttons; a tap sends its own line", async () => {
    const onAsk = vi.fn()
    render(<FollowupChips questions={CHOICES} disabled={false} onAsk={onAsk} />)
    const list = screen.getByRole("list", { name: /Hangisini kastettiniz/ })
    const buttons = within(list).getAllByRole("button")
    expect(buttons).toHaveLength(3)
    expect(buttons[0]).toHaveTextContent("Kategori")
    expect(buttons[0]).toHaveTextContent("Çakı")
    expect(buttons[0]).toHaveTextContent("42 ürün · Bıçaklar altında")
    expect(buttons[2]).toHaveTextContent("Ürün")
    buttons[1]?.focus()
    await userEvent.keyboard("{Enter}")
    expect(onAsk).toHaveBeenCalledWith("Koleksiyon: Çakı · 8 ürün")
  })

  it("wait while a turn is on its way", () => {
    render(<FollowupChips questions={CHOICES} disabled onAsk={vi.fn()} />)
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled()
    }
  })

  it("leave follow-up questions as they were", () => {
    render(<FollowupChips questions={["Geçen ay ne sattım?"]} disabled={false} onAsk={vi.fn()} />)
    expect(screen.getByRole("list", { name: "Sonraki sorular" })).toBeInTheDocument()
  })

  it("are kept whole (six) when read, while questions stay three", () => {
    const six = Array.from({ length: 7 }, (_, index) => `Kategori: Çakı ${index} · ${index} ürün`)
    const read = messageOf({ id: "m1", role: "assistant", blocks: [], suggestions: six })
    expect(read?.suggestions).toHaveLength(6)
    const questions = messageOf({
      id: "m2",
      role: "assistant",
      blocks: [],
      suggestions: ["a?", "b?", "c?", "d?"],
    })
    expect(questions?.suggestions).toHaveLength(3)
  })
})

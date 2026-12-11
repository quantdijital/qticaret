import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Input } from "../ui/input"
import { Textarea } from "../ui/textarea"
import { CountedField, FieldCounter, counterTone } from "./field-counter"

/**
 * A field's character count sits in the field's own frame (the owner,
 * 2026-12-11: a counter under the short description "havada kalmış gibi").
 */
describe("CountedField", () => {
  it("puts the counter inside the frame that holds the textarea", () => {
    render(
      <CountedField count={84} max={160}>
        <Textarea aria-label="Açıklama" placeholder="Örn. El yapımı kupa" />
      </CountedField>
    )
    const counter = screen.getByText("84/160")
    const frame = counter.closest("[data-slot=counted-field]")
    expect(frame).not.toBeNull()
    expect(frame).toContainElement(screen.getByRole("textbox", { name: "Açıklama" }))
    expect(counter).toHaveClass("absolute")
    // The text keeps a line free for it
    expect(frame).toHaveClass("[&_textarea]:pb-7")
  })

  it("stands left of a button at a one-line field's end", () => {
    render(
      <CountedField count={3} max={60} beside>
        <Input aria-label="Konu" placeholder="Örn. Yaz indirimi" />
      </CountedField>
    )
    expect(screen.getByText("3/60")).toHaveClass("right-10")
    expect(screen.getByText("3/60").closest("[data-slot=counted-field]")).toHaveClass(
      "[&_input]:pr-24"
    )
  })
})

describe("FieldCounter", () => {
  it("reads in the Turkish number format", () => {
    render(<FieldCounter count={1200} max={1500} />)
    expect(screen.getByText("1.200/1.500")).toBeInTheDocument()
  })

  it("warns near a hard limit and turns red past it; a guide only warns", () => {
    expect(counterTone(100, 160)).toBe("calm")
    expect(counterTone(150, 160)).toBe("near")
    expect(counterTone(161, 160)).toBe("over")
    expect(counterTone(150, 160, "guide")).toBe("calm")
    expect(counterTone(161, 160, "guide")).toBe("near")
  })
})

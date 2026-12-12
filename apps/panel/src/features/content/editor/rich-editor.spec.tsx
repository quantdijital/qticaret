import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import "@/lib/i18n"
import { TooltipProvider } from "@qticaret/admin-ui/ui/tooltip"
import { RichEditor } from "./rich-editor"

const EMPTY = { type: "doc", content: [{ type: "paragraph" }] }

function field(): HTMLElement {
  const el = document.querySelector<HTMLElement>("[data-slot=rich-editor]")
  if (!el) {
    throw new Error("no editor field")
  }
  return el
}

const tokens = (el: Element) => (el.getAttribute("class") ?? "").split(/\s+/)

describe("RichEditor: one field, as an input is drawn", () => {
  it("frames the toolbar and the text once, with the input's border, and no box inside", () => {
    // The owner, 2026-12-12: "açıklama ve kısa açıklamada inputlar neden box içinde box gibi görünüyor"
    render(
      <TooltipProvider>
        <RichEditor value={EMPTY} onChange={() => undefined} label="Açıklama" media={false} />
      </TooltipProvider>
    )
    expect(tokens(field())).toEqual(
      expect.arrayContaining(["rounded-md", "border", "border-input", "shadow-xs"])
    )
    // The toolbar is the field's top, behind a hairline: no ground of its own
    const toolbar = field().querySelector("[data-slot=rich-editor-toolbar]")
    if (!toolbar) {
      throw new Error("no toolbar")
    }
    expect(tokens(toolbar)).toContain("border-b")
    expect(tokens(toolbar).some((token) => token.startsWith("bg-"))).toBe(false)
    // Nothing inside draws a frame of its own; the block picker is a tool beside the others
    const framed = Array.from(field().querySelectorAll("*")).filter((el) => {
      const own = tokens(el)
      return own.includes("border") && !own.includes("border-transparent")
    })
    expect(framed).toEqual([])
    expect(screen.getByRole("combobox", { name: "Metin biçimi" })).toHaveClass("border-transparent")
  })
})

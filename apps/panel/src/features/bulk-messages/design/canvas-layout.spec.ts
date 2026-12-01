import { describe, expect, it } from "vitest"
import { measureFrame } from "./canvas-layout"

const placed = (doc: Document, classes: string, top: number, height: number) => {
  const element = doc.createElement("div")
  element.className = classes
  element.getBoundingClientRect = () =>
    ({ top, bottom: top + height, height, left: 0, right: 600, width: 600 }) as DOMRect
  doc.body.append(element)
}

describe("measureFrame (docs/27 M3 canvas)", () => {
  it("reads each block's place from its marks, a block's sections as one box", () => {
    const doc = document.implementation.createHTMLDocument("e-posta")
    placed(doc, "qtb-head1", 24, 72)
    // Outlook's copy of the mark is not the drawn section
    placed(doc, "qtb-prd1-outlook", 0, 999)
    placed(doc, "qtb-prd1", 96, 200)
    placed(doc, "qtb-prd1", 296, 180)
    placed(doc, "qtb-txt1 qte", 476, 48)
    placed(doc, "other", 0, 10)
    const { boxes } = measureFrame(doc)
    expect([...boxes.keys()]).toEqual(["head1", "prd1", "txt1"])
    expect(boxes.get("head1")).toEqual({ top: 24, height: 72, empty: false })
    expect(boxes.get("prd1")).toEqual({ top: 96, height: 380, empty: false })
    expect(boxes.get("txt1")).toEqual({ top: 476, height: 48, empty: true })
  })
})

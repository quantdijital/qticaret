import { describe, expect, it } from "vitest"
import { BLANK_IMAGE, trackBrokenImages } from "./broken-images"

/** Medya and Ürünler's cards (2026-12-12): a torn icon and the alt text spread over the card. */
describe("trackBrokenImages", () => {
  it("marks an image that fails and shows a blank pixel over its grey ground, alt kept", () => {
    const doc = document
    trackBrokenImages(doc)
    const img = doc.createElement("img")
    img.setAttribute("src", "https://cdn.example/missing.webp")
    img.setAttribute("srcset", "https://cdn.example/missing@2x.webp 2x")
    img.alt = "El yapımı çakı"
    doc.body.append(img)
    img.dispatchEvent(new Event("error"))
    expect(img).toHaveAttribute("data-broken")
    expect(img.getAttribute("src")).toBe(BLANK_IMAGE)
    expect(img).not.toHaveAttribute("srcset")
    expect(img.alt).toBe("El yapımı çakı")
    // The blank pixel loading does not unmark it
    img.dispatchEvent(new Event("load"))
    expect(img).toHaveAttribute("data-broken")
  })

  it("unmarks it when a new address loads", () => {
    const doc = document
    trackBrokenImages(doc)
    const img = doc.createElement("img")
    img.setAttribute("src", "https://cdn.example/missing.webp")
    doc.body.append(img)
    img.dispatchEvent(new Event("error"))
    img.setAttribute("src", "https://cdn.example/new.webp")
    img.dispatchEvent(new Event("load"))
    expect(img).not.toHaveAttribute("data-broken")
  })
})

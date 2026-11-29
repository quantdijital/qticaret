// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { t } from "@/lib/i18n"
// The theme's own parts: it exports pages, not these
import { ResidencyDeclaration } from "../../../../../packages/themes/atolye/src/checkout/Residency"
import { CHECKOUT_ERRORS } from "../../../../../packages/themes/atolye/src/checkout/errors"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const words = {
  residencyTitle: t("checkout.residency_title"),
  residencyNote: t("checkout.residency_note"),
  citizenQuestion: t("checkout.residency_citizen"),
  residentQuestion: t("checkout.residency_resident"),
  yes: t("checkout.residency_yes"),
  no: t("checkout.residency_no"),
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  host.remove()
})

/** docs/24 D1-6: two yes/no questions, never answered for the buyer, their refusal below. */
describe("the citizenship and residence declaration", () => {
  it("asks both questions, unanswered and required", () => {
    act(() => {
      root.render(<ResidencyDeclaration message={null} words={words} />)
    })
    const radios = [...host.querySelectorAll<HTMLInputElement>("input[type=radio]")]
    expect(radios.map((radio) => `${radio.name}=${radio.value}`)).toEqual([
      "turkish_citizen=yes",
      "turkish_citizen=no",
      "resident_in_turkey=yes",
      "resident_in_turkey=no",
    ])
    expect(radios.every((radio) => radio.required && !radio.checked)).toBe(true)
    expect(host.textContent).toContain("T.C. vatandaşı mısınız?")
  })

  it("says the lira refusal under the questions", () => {
    const message = t("international.resident_in_lira")
    act(() => {
      root.render(<ResidencyDeclaration message={message} words={words} />)
    })
    expect(host.querySelector("#ikamet-hata")?.textContent).toBe(message)
  })

  it("says the cart's move to lira in the payment form's words", () => {
    expect(CHECKOUT_ERRORS).toContain("checkout.resident_moved_to_lira")
    expect(t("checkout.resident_moved_to_lira")).toContain("TL")
  })
})

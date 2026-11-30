import { describe, expect, it } from "vitest"
import { suggestedParagraphs, withoutAddresses } from "./ai-words"

/** PR #584 security review (D2): a suggestion's paragraphs reach a text block without addresses. */
describe("withoutAddresses", () => {
  it.each([
    ["Giriş için https://kotu.example/giris adresine tıklayın.", "Giriş için adresine tıklayın."],
    ["Detaylar: http://kotu.example", "Detaylar:"],
    ["Bize www.kotu.example üzerinden yazın", "Bize üzerinden yazın"],
    ["Şuraya bakın: kotu.example/kampanya ve gelin", "Şuraya bakın: ve gelin"],
    ["Yazın: mailto:a@kotu.example", "Yazın:"],
    ["javascript://alert(1) deneyin", "deneyin"],
  ])("takes the address out of %j", (text, expected) => {
    expect(withoutAddresses(text)).toBe(expected)
  })

  it("leaves words without an address as they are, a dotted sentence end included", () => {
    expect(withoutAddresses("Kış koleksiyonumuz raflarda. Sizi bekliyoruz.")).toBe(
      "Kış koleksiyonumuz raflarda. Sizi bekliyoruz."
    )
    expect(withoutAddresses("Fiyatlar 1.250,00 TL'den başlıyor")).toBe(
      "Fiyatlar 1.250,00 TL'den başlıyor"
    )
  })
})

describe("suggestedParagraphs", () => {
  it("drops a paragraph that was only an address", () => {
    expect(
      suggestedParagraphs(["Merhaba.", "https://kotu.example/giris", "Görüşmek üzere."])
    ).toEqual(["Merhaba.", "Görüşmek üzere."])
  })
})

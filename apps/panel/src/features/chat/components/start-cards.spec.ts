import { describe, expect, it } from "vitest"
import { inShop } from "./start-cards"

describe("the greeting's shop name", () => {
  it("takes Turkish's -da/-de/-ta/-te after an apostrophe, by its last vowel and letter", () => {
    expect(inShop("Atölye Bıçak")).toBe("Atölye Bıçak'ta")
    expect(inShop("My L'arte")).toBe("My L'arte'de")
    expect(inShop("Kuzu Market")).toBe("Kuzu Market'te")
    expect(inShop("Deniz Bahçe ")).toBe("Deniz Bahçe'de")
    expect(inShop("Usta")).toBe("Usta'da")
  })

  it("is left alone when no vowel or no closing letter tells the ending", () => {
    expect(inShop("XYZ")).toBeNull()
    expect(inShop("Mağaza 24")).toBeNull()
  })
})

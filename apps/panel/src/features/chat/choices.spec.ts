import { describe, expect, it } from "vitest"
import { areChoices, choiceOf } from "./choices"

describe("a choice line", () => {
  it("reads the newer types in both languages, the longer word first", () => {
    expect(choiceOf("Menü bağlantısı: Kampanyalar · Ana menü")).toEqual({
      type: "menu_item",
      name: "Kampanyalar",
      detail: "Ana menü",
    })
    expect(choiceOf("Menü: Ana menü · Üst menü")).toEqual({
      type: "menu",
      name: "Ana menü",
      detail: "Üst menü",
    })
    expect(choiceOf("Blog yazısı: Kış bakımı")?.type).toBe("post")
    expect(choiceOf("Sayfa: Hakkımızda")?.type).toBe("page")
    expect(choiceOf("Segment: Sadık müşteriler · 120 kişi")?.type).toBe("segment")
    expect(choiceOf("Müşteri grubu: Toptan")?.type).toBe("customer_group")
    expect(choiceOf("Customer group: Wholesale")?.type).toBe("customer_group")
    expect(choiceOf("Menu link: Sale")?.type).toBe("menu_item")
  })

  it("leaves a follow-up question as one", () => {
    expect(choiceOf("Menüde ne var?")).toBeNull()
    expect(areChoices(["Sayfa: A", "Blog yazısı: B"])).toBe(true)
  })
})

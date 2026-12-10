import { CalendarCheck, CalendarClock, CalendarX2, CircleAlert, Undo2 } from "lucide-react"
import { describe, expect, it } from "vitest"
import { i18next } from "@/lib/i18n"
import { aiActionAlert } from "./ai-action-alert"

const tr = i18next.getFixedT("tr")
const en = i18next.getFixedT("en")

const data = (event: string, over: Record<string, unknown> = {}) => ({
  kind: "ai_action",
  event,
  action_id: "aiact_01JABCDEFGHJKMNPQRSTVW",
  conversation_id: "aichat_01JABCDEFGHJKMNPQRSTVW",
  action_kind: "products.update_prices",
  summary: "6 ürünün fiyatı %10 azalacak.",
  title: "Planlı işlem uygulandı: Fiyat güncelleme",
  description: "…",
  ...over,
})

describe('a planned chat action in the bell (adr/0093 Ek "Planlı eylemler")', () => {
  it("says it ran, with its summary, and opens its conversation", () => {
    const alert = aiActionAlert(tr, data("ran"))
    expect(alert?.title).toBe("Planlı işlem uygulandı: Fiyat güncelleme")
    // What happened first; the summary, written at proposal time, as the plan it was
    expect(alert?.description).toBe(
      "Sonuç sohbetinizde yazılı. Plan: 6 ürünün fiyatı %10 azalacak."
    )
    expect(alert?.Icon).toBe(CalendarCheck)
    expect(alert?.link).toEqual({
      to: "/chat/$conversationId",
      search: {},
      params: { conversationId: "aichat_01JABCDEFGHJKMNPQRSTVW" },
    })
  })

  it.each([
    ["failed", "Planlı işlem uygulanamadı: Fiyat güncelleme", CalendarX2],
    ["reverted", "Planlı işlem eski haline döndü: Fiyat güncelleme", Undo2],
    ["revert_failed", "Eski haline dönüş yapılamadı: Fiyat güncelleme", CalendarX2],
    ["reminder", "Yaklaşık bir saat sonra uygulanacak: Fiyat güncelleme", CalendarClock],
  ])("words %s with its own icon", (event, title, Icon) => {
    const alert = aiActionAlert(tr, data(event))
    expect(alert?.title).toBe(title)
    expect(alert?.Icon).toBe(Icon)
  })

  it.each([
    ["cancelled", "Planınız iptal edildi: Fiyat güncelleme"],
    ["revert_cancelled", "Dönüş planınız iptal edildi: Fiyat güncelleme"],
    ["interrupted", "Planlı işlem yarıda kaldı: Fiyat güncelleme"],
  ])("words the approver's %s", (event, title) => {
    expect(aiActionAlert(tr, data(event))?.title).toBe(title)
  })

  it.each([
    ["cancelled", "Plan iptal edildi (onaylayan ekipten çıktı): Fiyat güncelleme", CalendarX2],
    ["reverted", "Sahipsiz plan eski haline döndü: Fiyat güncelleme", Undo2],
    ["revert_failed", "Eski haline dönüş yapılamadı: Fiyat güncelleme", CalendarX2],
    ["interrupted", "Planlı işlem yarıda kaldı: Fiyat güncelleme", CircleAlert],
  ])("words the team's %s for owners and admins, opening the chat page", (event, title, Icon) => {
    const alert = aiActionAlert(tr, {
      kind: "ai_action_team",
      event,
      action_id: "aiact_01JABCDEFGHJKMNPQRSTVW",
      action_kind: "products.update_prices",
      summary: "6 ürünün fiyatı %10 azalacak.",
    })
    expect(alert?.title).toBe(title)
    expect(alert?.Icon).toBe(Icon)
    expect(alert?.link).toEqual({ to: "/chat", search: {}, params: {} })
  })

  it("keeps the reminder's summary ahead, and gives the team's events the plan after", () => {
    expect(aiActionAlert(tr, data("reminder"))?.description).toBe(
      "6 ürünün fiyatı %10 azalacak. İstemiyorsanız Sohbet > Planlananlar'dan iptal edin."
    )
    const team = aiActionAlert(en, {
      kind: "ai_action_team",
      event: "cancelled",
      action_kind: "products.update_prices",
      summary: "Prices of 6 products will change.",
    })
    expect(team?.description).toBe("Nothing changed. Plan: Prices of 6 products will change.")
    expect(aiActionAlert(tr, data("ran", { summary: "" }))?.description).toBe(
      "Sonuç sohbetinizde yazılı."
    )
  })

  it("leaves a team event it does not know", () => {
    expect(aiActionAlert(tr, { kind: "ai_action_team", event: "reminder" })).toBeNull()
  })

  it("speaks the panel's language", () => {
    expect(aiActionAlert(en, data("reminder"))?.title).toBe("Runs in about an hour: Price update")
  })

  it("opens the chat page when the conversation id is not one", () => {
    expect(aiActionAlert(tr, data("ran", { conversation_id: "../x" }))?.link.to).toBe("/chat")
  })

  it("is not about another alert nor an unknown event", () => {
    expect(aiActionAlert(tr, { kind: "low_stock" })).toBeNull()
    expect(aiActionAlert(tr, data("exploded"))).toBeNull()
  })
})

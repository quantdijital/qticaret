import { pushPayloadOf, pushUrlOf, testPushPayload } from "../payload"

const ORDER_ID = "order_01JABCDEFGHJKMNPQRSTVWXYZ"

describe("pushPayloadOf (adr/0094 §5)", () => {
  it("words a new order from its number and total only", () => {
    const payload = pushPayloadOf({
      id: "noti_1",
      trigger_type: "orders.new_order",
      resource_id: ORDER_ID,
      data: {
        kind: "new_order",
        order_id: ORDER_ID,
        number: "1042",
        total: "₺1.250,00",
        title: "Yeni sipariş: #1042",
        customer_name: "Ayşe Yılmaz",
        email: "ayse@example.com",
      },
    })
    expect(payload).toEqual({
      title: "Yeni sipariş #1042 · ₺1.250,00",
      body: "Siparişi açmak için dokunun.",
      url: `/orders/${ORDER_ID}`,
      tag: `orders.new_order:${ORDER_ID}`,
    })
    expect(JSON.stringify(payload)).not.toMatch(/Ayşe|ayse/)
  })

  it("words the new alerts from the order's number", () => {
    const canceled = pushPayloadOf(
      {
        id: "noti_2",
        trigger_type: "orders.canceled",
        data: { kind: "order_canceled", order_id: ORDER_ID, number: "7" },
      },
      "en"
    )
    expect(canceled.title).toBe("Order #7 was cancelled")
    expect(canceled.url).toBe(`/orders/${ORDER_ID}`)
    const requested = pushPayloadOf({
      id: "noti_3",
      trigger_type: "returns.requested",
      data: { kind: "return_requested", order_id: ORDER_ID, number: "7" },
    })
    expect(requested.title).toBe("İade talebi #7")
    expect(requested.url).toBe("/orders/returns")
  })

  it("falls to the group's line when a value is missing, never a half-filled one", () => {
    const payload = pushPayloadOf({
      id: "noti_4",
      trigger_type: "orders.new_order",
      data: { number: "1042" },
    })
    expect(payload.title).toBe("Sipariş uyarısı")
    expect(payload.title).not.toContain("{{")
  })

  it("takes no value longer than a number or a total, nor one with control characters", () => {
    const long = pushPayloadOf({
      id: "noti_5",
      trigger_type: "orders.canceled",
      data: { number: "Ayşe Yılmaz, Atatürk Cad. No 5 Kadıköy İstanbul" },
    })
    expect(long.title).toBe("Sipariş uyarısı")
    const control = pushPayloadOf({
      id: "noti_6",
      trigger_type: "orders.canceled",
      data: { number: "7\u0007" },
    })
    expect(control.title).toBe("Sipariş uyarısı")
  })

  it("never puts a contact message's or a support session's stored title on a lock screen", () => {
    const contact = pushPayloadOf({
      id: "noti_7",
      trigger_type: "contact_message.received",
      data: { kind: "contact_message", title: "Yeni iletişim mesajı: Ayşe'den şikâyet" },
    })
    expect(contact.title).toBe("Yeni iletişim mesajı")
    expect(contact.url).toBe("/customers/contact-messages")
    const support = pushPayloadOf({
      id: "noti_8",
      trigger_type: "support_access.started",
      data: { title: "Destek oturumu açıldı: Mehmet Kaya" },
    })
    expect(support.title).toBe("Sistem uyarısı")
    expect(JSON.stringify([contact, support])).not.toMatch(/Ayşe|Mehmet/)
  })

  it("uses the bell's own title for a kind whose writers keep people out of it", () => {
    const payload = pushPayloadOf({
      id: "noti_9",
      trigger_type: "stock.low",
      data: { kind: "low_stock", product_id: "prod_01JABCDEFGH", title: "Stok azaldı: Şef bıçağı" },
    })
    expect(payload).toMatchObject({
      title: "Stok azaldı: Şef bıçağı",
      body: "Ayrıntılar için dokunun.",
      url: "/products/prod_01JABCDEFGH",
    })
  })

  it("masks a record id in a stored title", () => {
    const payload = pushPayloadOf({
      id: "noti_10",
      trigger_type: "payments.orphan_recorded",
      data: { title: "Sepet cart_01JABCDEFGHJKMNPQRSTVWXYZ için ödeme" },
    })
    expect(payload.title).toBe("Sepet — için ödeme")
  })

  it("clips a long title and body", () => {
    const payload = pushPayloadOf({
      id: "noti_11",
      trigger_type: "stock.low",
      data: { title: "x".repeat(500) },
    })
    expect(payload.title.length).toBeLessThanOrEqual(120)
    expect(payload.title.endsWith("…")).toBe(true)
  })
})

describe("pushUrlOf", () => {
  it.each([
    [{ kind: "wholesale_order", order_id: ORDER_ID }, "/wholesale/orders"],
    [{ kind: "fraud_review", order_id: ORDER_ID }, "/orders/review"],
    [{ kind: "low_stock" }, "/inventory?view=low"],
    [{ order_id: ORDER_ID }, `/orders/${ORDER_ID}`],
    // Never a path of the alert's choosing
    [{ order_id: "../settings" }, "/notifications"],
    [{ order_id: "order_1/../../x" }, "/notifications"],
    [{}, "/notifications"],
  ])("%j → %s", (data, url) => {
    expect(pushUrlOf(data)).toBe(url)
  })
})

describe("testPushPayload", () => {
  it("opens the alerts page", () => {
    expect(testPushPayload()).toEqual({
      title: "Deneme bildirimi",
      body: "Bu cihaz mağaza bildirimlerini alıyor.",
      url: "/notifications",
      tag: "staff-push-test",
    })
  })
})

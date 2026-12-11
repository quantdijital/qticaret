import type { MessageLocale } from "../errors/messages"
import type { AlertGroup } from "./feed"

/**
 * What a bell alert says on a lock screen (adr/0094 §5): a title and a
 * short line, never a customer's name, address, phone or words. The main
 * kinds have their own text here, filled from the alert's numbers only
 * (`PUSH_PARAMS`); the rest say their group's line, or the bell's own
 * title where that never carries a person (lib/staff-push/payload.ts).
 */

export interface PushText {
  title: string
  body: string
}

/** The only values a push text is filled with: an order's number, a total. */
export const PUSH_PARAMS = ["number", "total"] as const

export const PUSH_MESSAGES: Readonly<Record<MessageLocale, Readonly<Record<string, PushText>>>> = {
  tr: {
    "orders.new_order": {
      title: "Yeni sipariş #{{number}} · {{total}}",
      body: "Siparişi açmak için dokunun.",
    },
    "orders.bank_transfer_pending": {
      title: "Havale bekleyen sipariş #{{number}}",
      body: "Para gelince siparişi onaylayın.",
    },
    "wholesale.order_placed": {
      title: "Yeni toptan sipariş #{{number}}",
      body: "Toptan siparişleri açmak için dokunun.",
    },
    "orders.canceled": {
      title: "Sipariş iptal edildi #{{number}}",
      body: "Siparişi açmak için dokunun.",
    },
    "returns.requested": {
      title: "İade talebi #{{number}}",
      body: "Talebi incelemek için dokunun.",
    },
    "contact_message.received": {
      title: "Yeni iletişim mesajı",
      body: "Müşteriler > İletişim mesajları'nda okuyun.",
    },
  },
  en: {
    "orders.new_order": {
      title: "New order #{{number}} · {{total}}",
      body: "Tap to open the order.",
    },
    "orders.bank_transfer_pending": {
      title: "Order #{{number}} awaits a bank transfer",
      body: "Confirm the order when the money arrives.",
    },
    "wholesale.order_placed": {
      title: "New wholesale order #{{number}}",
      body: "Tap to open wholesale orders.",
    },
    "orders.canceled": {
      title: "Order #{{number}} was cancelled",
      body: "Tap to open the order.",
    },
    "returns.requested": {
      title: "Return request #{{number}}",
      body: "Tap to review the request.",
    },
    "contact_message.received": {
      title: "New contact message",
      body: "Read it under Customers > Contact messages.",
    },
  },
}

/** A group's line: the title of an alert with no text of its own. */
export const PUSH_GROUP_TITLES: Readonly<Record<MessageLocale, Record<AlertGroup, string>>> = {
  tr: {
    orders: "Sipariş uyarısı",
    wholesale: "Toptan satış uyarısı",
    payments: "Ödeme uyarısı",
    stock: "Stok uyarısı",
    invoices: "Fatura uyarısı",
    messages: "Mesaj uyarısı",
    system: "Sistem uyarısı",
    marketplaces: "Pazaryeri uyarısı",
  },
  en: {
    orders: "Order alert",
    wholesale: "Wholesale alert",
    payments: "Payment alert",
    stock: "Stock alert",
    invoices: "Invoice alert",
    messages: "Message alert",
    system: "System alert",
    marketplaces: "Marketplace alert",
  },
}

/** The line under a title that has no text of its own. */
export const PUSH_DEFAULT_BODY: Readonly<Record<MessageLocale, string>> = {
  tr: "Ayrıntılar için dokunun.",
  en: "Tap for the details.",
}

/** A test push, sent from the member's own settings. */
export const PUSH_TEST_TEXT: Readonly<Record<MessageLocale, PushText>> = {
  tr: { title: "Deneme bildirimi", body: "Bu cihaz mağaza bildirimlerini alıyor." },
  en: { title: "Test notification", body: "This device gets the shop's alerts." },
}

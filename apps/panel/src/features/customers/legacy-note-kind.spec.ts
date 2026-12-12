import { describe, expect, it } from "vitest"
import { isMachineNote } from "./legacy-note-kind"

describe("an imported note's kind", () => {
  it.each([
    "PAYTR NOTIFICATION - Payment Accepted\n\nTotal Paid: ₺2.835",
    "Şu öğeye 60 dakika stok bekletme uygulandı:\n- Bıçak × 1",
    "Sipariş Hazırlanıyor durumundan Kargoya Verildi durumunda geçirildi.",
    '"Kargoya verildi" e-postası gönderildi.',
    "Kargo kaydı açıldı: Yurtiçi Kargo, gönderi kodu 4544",
    "Yurtiçi Kargo takip numarası (otomatik, gönderi kodu): 700392332511",
    "Yurtiçi Kargo: teslim edildi. Sipariş Kargoya Verildi durumundan Tamamlandı durumunda geçirildi.",
    "Order status changed from Pending payment to Processing.",
    "Stock levels reduced: Knife (KN-1) 5→4",
    "Stok düzeyleri düştü: Şef Bıçağı (1→0)",
  ])("knows a machine's line: %s", (text) => {
    expect(isMachineNote(text)).toBe(true)
  })

  it.each([
    "Müşteri aradı, paketin kapıya bırakılmasını istedi.",
    "Kargo takip numarası elle silindi.",
    "KDV dahil fatura istedi.",
    "Hediye paketi yapıldı.",
  ])("leaves a person's note a note: %s", (text) => {
    expect(isMachineNote(text)).toBe(false)
  })
})

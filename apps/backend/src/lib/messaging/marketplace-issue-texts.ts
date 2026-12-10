import type { IssueTrigger } from "../marketplaces/issues"

/**
 * Our Turkish summary of each marketplace alert (docs/entegrasyonlar/
 * pazaryeri-standardi.md §3), for the bell and the staff e-mail alike; the
 * marketplace's own sentence is shown beside it as it came. Part of the
 * message catalog (`texts.ts`); the team's alerts are Turkish only.
 */
export const MARKETPLACE_TRIGGER_LABELS: Readonly<Record<IssueTrigger, string>> = {
  listing_rejected: "Ürün reddedildi",
  listing_needs_document: "Ürün için belge isteniyor",
  listing_delisted: "Ürün pazaryerinde satıştan kaldırıldı",
  listing_invalid: "Ürün gönderilmedi: önce düzeltilmesi gerekiyor",
  mapping_incomplete: "Kategori eşlemesi eksik",
  stock_price_failed: "Stok ya da fiyat gönderilemedi",
  price_reference_capped: "İndirim öncesi fiyat son 10 günün en düşüğüyle sınırlandı",
  order_import_failed: "Sipariş alınamadı",
  oversold: "Stokta olmayan ürün satıldı",
  order_cancelled_after_pick: "Hazırlanan sipariş iptal edildi",
  ship_by_approaching: "Kargoya verme süresi yaklaşıyor",
  claim_new: "Yeni iade talebi",
  claim_deadline: "İade talebi kendiliğinden onaylanmak üzere",
  fulfillment_push_failed: "Kargo ya da fatura bildirilemedi",
  credentials_invalid: "API anahtarı geçersiz; kanal durduruldu",
  access_forbidden: "Pazaryeri erişimi reddediyor; kanal durduruldu",
  webhook_inactive: "Pazaryeri bildirimleri kapalı",
  rate_limited_long: "Pazaryeri istekleri uzun süredir sınırlıyor",
  import_gap: "Bir dönemin siparişleri alınamadı",
  sync_stalled: "Eşitleme durdu",
  question_new: "Yeni müşteri sorusu",
  question_answer_rejected: "Soru yanıtı pazaryerince reddedildi",
  import_failed: "Ürün aktarılamadı ya da seçiminizi bekliyor",
  import_finished: "Ürün aktarımı bitti",
}

export const MARKETPLACE_ISSUE_TEXTS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    Object.entries(MARKETPLACE_TRIGGER_LABELS).map(([trigger, label]) => [
      `staff_marketplace.trigger.${trigger}`,
      label,
    ])
  ),
  "staff_marketplace.subject": "{{channel}}: {{label}}",
  "staff_marketplace.digest_subject": "Pazaryeri sorunları: günlük özet",
  "staff_marketplace.preheader": "Ayrıntılar panelde, Satış kanalları > Sorunlar sekmesinde.",
  "staff_marketplace.heading": "Pazaryerinde ilgi bekleyen bir sorun var",
  "staff_marketplace.digest_heading": "Dünkü pazaryeri sorunları",
  "staff_marketplace.intro":
    "Son bir saatte aynı türden sorunlar tek e-postada toplanır. Satırları ve pazaryerinin açıklamasını Sorunlar sekmesinde görebilir, düzelttikten sonra yeniden deneyebilirsiniz.",
  "staff_marketplace.digest_intro":
    "Son 24 saatte görülen sorunlar kanal ve türe göre sayıldı. Ayrıntılar Sorunlar sekmesinde.",
  "staff_marketplace.remote_text": "Pazaryerinin açıklaması: {{text}}",
  "staff_marketplace.count": "{{count}} kayıt",
}

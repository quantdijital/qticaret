import type { MessageLocale } from "../errors/messages"
import { AI_ACTION_ALERTS } from "./ai-action-alerts"
import { MARKETPLACE_ALERTS } from "./marketplace-alerts"

/**
 * The shop's alerts as plain text (adr/0020): Medusa's notification feed
 * takes `title` and `description` as they are, so they are worded on the
 * server. The panel words alerts from their data in its own language; these
 * texts are what Medusa's own admin shows.
 */

// One language until F19 (DEFAULT_LOCALE in packages/types)
export const NOTIFICATION_LOCALE: MessageLocale = "tr"

interface AlertText {
  title: string
  description: string
}

export const NOTIFICATION_MESSAGES: Readonly<
  Record<MessageLocale, Readonly<Record<string, AlertText>>>
> = {
  tr: {
    ...MARKETPLACE_ALERTS.tr,
    ...AI_ACTION_ALERTS.tr,
    "contact.message_received": {
      title: "Yeni iletişim mesajı: {{subject}}",
      description: "Müşteriler > İletişim mesajları'nda okuyun.",
    },
    "contact.booking_received": {
      title: "Rezervasyon talebi: {{product}}",
      description: "{{request}} Müşteriler > İletişim mesajları'nda okuyup müşteriyi arayın.",
    },
    "contact.kvkk_received": {
      title: "Yeni KVKK başvurusu",
      description:
        "Kanun 30 gün içinde yanıt ister; son gün {{due}}. Müşteriler > İletişim mesajları'nda okuyun.",
    },
    "stock.low_stock": {
      title: "Düşük stok: {{name}}",
      description: "{{available}} adet kaldı (eşik {{threshold}}).",
    },
    "messaging.sms_daily_limit": {
      title: "Günlük SMS sınırının %80'i doldu",
      description:
        "Bugün {{count}}/{{limit}} SMS gönderildi. Sınıra ulaşınca SMS gitmez; Ayarlar > SMS'ten değiştirebilirsiniz.",
    },
    "campaigns.paused_complaints": {
      title: "Toplu mesaj durduruldu: {{name}}",
      description:
        "Şikâyet ya da geri dönen e-posta oranı sınırı aştı. Kitleyi ve içeriği inceleyip Pazarlama > Toplu mesaj'dan sürdürebilirsiniz.",
    },
    "messaging.email_daily_limit": {
      title: "Günlük e-posta sınırının %80'i doldu",
      description:
        "Bugün {{count}}/{{limit}} e-posta gönderildi. Sınıra ulaşınca e-posta gitmez; Ayarlar > Bildirimler'den değiştirebilirsiniz.",
    },
    "messaging.email_credits_warn": {
      title: "Aylık pazarlama e-postası hakkının %80'i kullanıldı",
      description:
        "Bu ay {{used}}/{{allowance}} pazarlama e-postası gönderildi, {{remaining}} kaldı. Hak bitince kampanyalar durur; Pazarlama > Toplu mesaj'dan ek paket alabilirsiniz.",
    },
    "messaging.email_credits_exhausted": {
      title: "Pazarlama e-postası hakkı bitti",
      description:
        "Kampanyalar ek paket alınana ya da yeni ay başlayana kadar bekler; sipariş ve hesap e-postaları gitmeye devam eder. Pazarlama > Toplu mesaj'dan ek paket alabilirsiniz.",
    },
    "messaging.email_fair_use": {
      title: "İşlem e-postaları adil kullanım sınırını aştı",
      description:
        "Bu ay {{count}} işlem e-postası gönderildi (sınır {{limit}}). Gönderim durmaz; sürerse sizinle iletişime geçeceğiz.",
    },
    "ai.credits_low": {
      title: "Yapay zekâ krediniz azaldı",
      description:
        "{{left}} kredi kaldı (uyarı eşiği {{threshold}}). Eklentiler > Yapay zekâ'dan kredi yükleyebilirsiniz.",
    },
    "ai.credits_empty": {
      title: "Yapay zekâ krediniz bitti",
      description:
        "Yapay zekâ özellikleri ek kredi alınana ya da yeni dönem başlayana kadar çalışmaz. Eklentiler > Yapay zekâ'dan kredi yükleyebilirsiniz.",
    },
    "messaging.smtp_rejections": {
      title: "E-posta sunucunuz alıcıları reddediyor",
      description:
        "Son {{minutes}} dakikada {{sends}} e-postanın {{rejections}} tanesi alıcı adresi yok diye reddedildi. Bu çoğunlukla sunucu ayarı sorunudur; adresler gönderilmeyenler listesine yazılmıyor. Sunucunuzu kontrol edip Ayarlar > E-posta ve SMS'ten deneme e-postası gönderin.",
    },
    "orders.bank_transfer_pending": {
      title: "Havale bekleniyor: #{{number}}",
      description: "{{total}} tutarındaki ödeme gelince siparişi onaylayın.",
    },
    "payments.completion_stuck": {
      title: "{{provider}} ödemesi siparişe dönüşemiyor",
      description:
        "{{amount}} ({{reference}}, sepet {{cart}}) için sipariş açılamadı; denenmeye devam ediyor. Stok ve depo ayarlarını kontrol edin.",
    },
    "payments.refunded_before_order": {
      title: "İade edilmiş {{provider}} ödemesi siparişe dönüştürülmedi",
      description:
        "{{amount}} ({{reference}}, sepet {{cart}}) {{provider}} panelinde iade edilmiş görünüyor.",
    },
    "payments.payment_beside_order": {
      title: "Siparişi olan sepete ikinci {{provider}} ödemesi",
      description:
        "{{amount}} ({{reference}}, sepet {{cart}}) başka bir ödemeyle açılmış siparişin sepetine alındı; otomatik iade yapılmadı. Müşterinin iki kez ödeyip ödemediğini kontrol edin.",
    },
    "payments.refund_incomplete": {
      title: "{{provider}} iadesi yapıldı, kaydı yarım kaldı",
      description:
        "Sipariş {{cart}} için {{amount}} iade ({{reference}}) {{provider}} tarafında yapılmış ya da yapılmış olabilir, ancak kaydı tamamlanamadı. Kayıt otomatik olarak denetleniyor; bir saat sonra hâlâ yarımsa {{provider}} panelinden kontrol edin. Aynı iadeyi yeniden yapmayın.",
    },
    "payments.refund_unresolved": {
      title: "Bir iade bir saattir doğrulanamadı",
      description:
        "Sipariş {{cart}} için {{amount}} iadenin ({{reference}}, {{provider}}) kaydı otomatik denetimde tamamlanamadı. Sipariş sayfasındaki iadeyi ödeme kuruluşunun kaydıyla karşılaştırın; aynı iadeyi yeniden yapmayın.",
    },
    "payments.cancel_refund_order_open": {
      title: "İptal iadesi tamamlandı ama sipariş iptal edilmedi",
      description:
        "Sipariş {{cart}} için {{amount}} iptal iadesi ({{reference}}, {{provider}}) yapıldı, ancak sipariş hâlâ açık. Siparişi iptal edin; kargolamayın.",
    },
    "payments.shelf_restored": {
      title: "Geçici stok düzeltmesi geri alındı",
      description: "Sepet {{cart}} için artırılan stok geri alındı; stok sayılarını kontrol edin.",
    },
    "orders.new_order": {
      title: "Yeni sipariş: #{{number}}",
      description: "{{total}} tutarında. Siparişler'de görün.",
    },
    "orders.canceled": {
      title: "Sipariş iptal edildi: #{{number}}",
      description: "{{total}} tutarında. Kargolamayın; ödeme alındıysa iadesini kontrol edin.",
    },
    "returns.requested": {
      title: "Yeni iade talebi: #{{number}}",
      description: "Siparişler > İadeler'de inceleyip onaylayın ya da reddedin.",
    },
    "wholesale.order_placed": {
      title: "Yeni toptan sipariş: #{{number}}",
      description: "{{total}} tutarında. Müşteriler > Toptancılar > Siparişler'de görün.",
    },
    "payments.wholesale_price_check": {
      title: "Toptan sepetin ödemesi başlatılamadı",
      description:
        "Sepet {{cart}} toptancının bugünkü fiyatlarına getirilemedi; ödeme alınmadı. Bu sepetteki ürünlerin toptan ve perakende fiyatlarını kontrol edin.",
    },
    "orders.stock_short": {
      title: "Stok yetersiz sipariş #{{number}}",
      description:
        "Eksik: {{lines}}. Üretin ya da tedarik edin; edemeyecekseniz siparişi iptal edip iade edin.",
    },
    "orders.fraud_review": {
      title: "#{{number}} incelemede (puan {{score}})",
      description: "Şüpheli görünen sipariş kargoya verilmeden önce onayınızı bekliyor.",
    },
    "integrations.account_changed": {
      title: "{{provider}} hesap bilgileri değişti",
      description: "{{who}}: {{what}}",
    },
    "payments.orphan_recorded": {
      title: "{{provider}} ödemesi siparişe dönüşmedi",
      description: "{{amount}} ({{reference}}) otomatik olarak iade ediliyor.",
    },
    "payments.orphan_refunded": {
      title: "{{provider}} ödemesi iade edildi",
      description: "{{amount}} ({{reference}}) müşteriye geri verildi.",
    },
    "payments.orphan_refund_failed": {
      title: "{{provider}} ödemesi iade edilemedi",
      description: "{{amount}} ({{reference}}) {{provider}} panelinden elle iade edilmeli.",
    },
    "payments.orphan_order_exists": {
      title: "{{provider}} ödemesi iade edilmedi: siparişi var",
      description:
        "{{amount}} ({{reference}}) iade listesine yazılmıştı, ancak sipariş {{order}} bu ödemeyle açılmış. Otomatik iade durduruldu; siparişi ve ödemeyi kontrol edin, iade etmeyin.",
    },
    "webhooks.disabled": {
      title: "{{host}} webhook aboneliği kapatıldı",
      description: "Arka arkaya 8 teslim başarısız oldu; Ayarlar > Dış API'den açabilirsiniz.",
    },
    "exchange_rates.refresh_failed": {
      title: "Bugünkü {{currency}} kuru alınamadı",
      description: "Yurt dışı fiyatlar son kurla kalıyor; yarın yeniden denenecek.",
    },
    "accounting.sync_stopped": {
      title: "Bir {{source}} muhasebe programına aktarılamadı",
      description: "Defalarca denendi; Ayarlar > Muhasebe'den yeniden deneyin.",
    },
    "support.reply": {
      title: "Destek talebinize yanıt geldi (#{{number}})",
      description: "{{subject}}. Ayarlar > Destek'ten okuyup yanıtlayabilirsiniz.",
    },
    "support_access.started": {
      title: "Platform desteği panelinize giriş yaptı ({{operator}})",
      description:
        "Gerekçe: {{reason}}. Oturum {{ends_at}}'de biter; Ayarlar > Güvenlik'ten sonlandırabilirsiniz.",
    },
    "migration.not_found_seen": {
      title: "Kesimden sonra {{count}} adres 404 verdi",
      description:
        "{{known}} tanesi eski sitenin bilinen adresi; Ayarlar > Taşıma'dan 301 ya da 410 kararı verin.",
    },
    "booking.confirm_failed": {
      title: "#{{order}} siparişinin rezervasyonu onaylanamadı",
      description:
        "Ödeme alındı ama kalkışta yer kalmamış. Müşteriyle görüşüp tarihi değiştirin ya da iade edin.",
    },
    "booking.travelers_attach_failed": {
      title: "#{{order}} siparişinin katılımcı bilgileri rezervasyona eklenemedi",
      description:
        "Rezervasyon geçerli ama katılımcı listesi boş görünüyor. Katılımcı bilgilerini müşteriden isteyin.",
    },
    "booking.refund_by_hand": {
      title: "#{{order}} siparişinin iptal edilen rezervasyonu elle iade edilecek",
      description:
        "Yer geri verildi ama para kendiliğinden gönderilmedi (havale, kapıda ödeme, hediye kartı ya da ödenenden fazla pay). İadeyi siparişin sayfasından elle yapın.",
    },
    "booking.cash_share_by_hand": {
      title: "#{{order}} siparişinde iptal edilen kalkışın payı elle iade edilecek",
      description:
        "Kapıda ödeme tahsilatı siparişin tamamıyla kaydedildi; iptal edilen kalkışın payı {{amount}} TL. Kurye siparişin tamamını aldıysa kalkışın payını siparişin sayfasından iade edin; kalkışın payını almadıysa iade etmeyin.",
    },
    "booking.departure_refund_given_up": {
      title: "#{{order}} siparişinin iptal edilen kalkışı için iade yapılamadı",
      description:
        "Bugünkü denemelerin hepsi başarısız oldu; rezervasyon ve para olduğu gibi duruyor. Siparişin sayfasından bakın; yarın yeniden denenecek.",
    },
    "einvoice.issue_stopped": {
      title: "#{{order}} siparişinin faturası kesilemedi",
      description:
        "Kendiliğinden yeniden denenmeyecek; sipariş sayfasındaki fatura kartından bakın.",
    },
    "einvoice.expense_voucher_due": {
      title: "#{{order}} siparişinin iadesi için gider pusulası düzenleyin",
      description:
        "Yalnızca iade edilen ürün ve miktarlar için, ilk faturaya bağlı olarak; taslağı sipariş sayfasının fatura kartında.",
    },
    "einvoice.return_invoice_due": {
      title: "#{{order}} siparişinin iadesi için şirketin iade faturasını kaydedin",
      description:
        "Alıcı şirket iade faturası keser; gelince numarasını sipariş sayfasının fatura kartından girin.",
    },
    "einvoice.return_needed": {
      title: "İptal edilen #{{order}} siparişinin faturası duruyor",
      description:
        "Kendi programınızda kestiyseniz orada iptal edin (e-Arşiv: alıcıya iletildiği günden itibaren 8 gün). Süre geçtiyse ya da e-Fatura ise kaydı uygun belgeyle düzeltin.",
    },
    // adr/0032 Ek 2026-11-03: MSY md. 12/1
    "returns.refund_deadline_near": {
      title: "#{{order}} siparişinin iadesi için son gün {{due}}",
      description:
        "Ürün iade kargosuna verildikten (bilinmiyorsa depoya ulaştıktan) sonra para 14 gün içinde iade edilmeli. İade talepleri listesinden teslim alıp iade edin.",
    },
    "payments.statement_mismatch": {
      title: "{{provider}} dökümü {{day}} günü tutmuyor",
      description: "{{count}} fark var; Raporlar > Finans'ta listelendi.",
    },
    // adr/0051: payment links
    "payment_links.paid": {
      title: "Ödeme bağlantısı {{number}} ödendi ({{total}})",
      description: "Sipariş oluştu; Siparişler'de görebilirsiniz.",
    },
    "payment_links.prices_changed": {
      title: "Ödeme bağlantısı {{number}}: fiyatlar değişti",
      description:
        "Müşteri ödeyemedi. Siparişler > Ödeme bağlantıları'ndan bugünkü fiyatlarla yeni bağlantı oluşturun.",
    },
    "payment_links.out_of_stock": {
      title: "Ödeme bağlantısı {{number}}: stokta olmayan ürün",
      description:
        "Müşteri ödeyemedi. Stoğu güncelleyin ya da bağlantıyı iptal edip yenisini oluşturun.",
    },
    "payment_links.paid_on_delivery": {
      title: "Ödeme bağlantısı {{number}}: sipariş verildi ({{total}})",
      description: "Ödeme kapıda alınacak; sipariş Siparişler'de.",
    },
    "payment_links.needs_review": {
      title: "Ödeme bağlantısı {{number}}: siparişi kontrol edin",
      description:
        "Bu bağlantıdan beklenmeyen bir sipariş oluştu. Aynı bağlantı için iki kez ödeme alınıp alınmadığına Siparişler'den bakın.",
    },
  },
  en: {
    ...MARKETPLACE_ALERTS.en,
    ...AI_ACTION_ALERTS.en,
    "contact.message_received": {
      title: "New contact message: {{subject}}",
      description: "Read it under Customers > Contact messages.",
    },
    "contact.booking_received": {
      title: "Booking request: {{product}}",
      description: "{{request}} Read it under Customers > Contact messages and call the customer.",
    },
    "contact.kvkk_received": {
      title: "New KVKK data request",
      description:
        "The law asks for an answer within 30 days; the last day is {{due}}. Read it under Customers > Contact messages.",
    },
    "messaging.sms_daily_limit": {
      title: "80% of today's SMS limit used",
      description:
        "{{count}}/{{limit}} texts sent today. At the limit no text goes; change it under Settings > SMS.",
    },
    "campaigns.paused_complaints": {
      title: "Bulk message stopped: {{name}}",
      description:
        "Its complaint or bounce rate passed the limit. Review the audience and content, then resume it under Marketing > Bulk messages.",
    },
    "messaging.email_daily_limit": {
      title: "80% of today's e-mail limit used",
      description:
        "{{count}}/{{limit}} e-mails sent today. At the limit no e-mail goes; change it under Settings > Notifications.",
    },
    "messaging.email_credits_warn": {
      title: "80% of this month's marketing e-mails used",
      description:
        "{{used}}/{{allowance}} marketing e-mails sent this month, {{remaining}} left. When they run out campaigns stop; buy an extra pack under Marketing > Bulk messages.",
    },
    "messaging.email_credits_exhausted": {
      title: "Marketing e-mails used up",
      description:
        "Campaigns wait until a pack is bought or a new month starts; order and account e-mails keep going. Buy an extra pack under Marketing > Bulk messages.",
    },
    "messaging.email_fair_use": {
      title: "Transactional e-mail passed its fair-use line",
      description:
        "{{count}} transactional e-mails sent this month (line {{limit}}). Nothing stops; if it goes on we will get in touch.",
    },
    "ai.credits_low": {
      title: "Your AI credits are running low",
      description:
        "{{left}} credits left (warning line {{threshold}}). Top up under Extensions > AI.",
    },
    "ai.credits_empty": {
      title: "Your AI credits are used up",
      description:
        "AI features stop until credits are topped up or the next period starts. Top up under Extensions > AI.",
    },
    "messaging.smtp_rejections": {
      title: "Your mail server is refusing recipients",
      description:
        "In the last {{minutes}} minutes {{rejections}} of {{sends}} e-mails were refused as having no such recipient. This is usually a server setting; the addresses are not being put on the do-not-send list. Check your server, then send a test e-mail from Settings > E-mail and SMS.",
    },
    "orders.bank_transfer_pending": {
      title: "Bank transfer awaited: #{{number}}",
      description: "Confirm the order once the {{total}} payment arrives.",
    },
    "payments.completion_stuck": {
      title: "A {{provider}} payment cannot become an order",
      description:
        "No order opened for {{amount}} ({{reference}}, cart {{cart}}); it is still being tried. Check the stock and warehouse settings.",
    },
    "payments.refunded_before_order": {
      title: "A refunded {{provider}} payment was not made an order",
      description:
        "{{amount}} ({{reference}}, cart {{cart}}) shows as refunded in {{provider}}'s panel.",
    },
    "payments.payment_beside_order": {
      title: "A second {{provider}} payment for a cart already ordered",
      description:
        "{{amount}} ({{reference}}, cart {{cart}}) was taken for a cart whose order another payment opened; it was not refunded automatically. Check whether the customer paid twice.",
    },
    "payments.refund_incomplete": {
      title: "A {{provider}} refund was made, its record is incomplete",
      description:
        "The {{amount}} refund ({{reference}}) for order {{cart}} was, or may have been, made at {{provider}}, but its record could not be completed. It is checked automatically; if it is still incomplete in an hour, check {{provider}}'s panel. Do not make the same refund again.",
    },
    "payments.refund_unresolved": {
      title: "A refund could not be confirmed for an hour",
      description:
        "The record of the {{amount}} refund ({{reference}}, {{provider}}) for order {{cart}} could not be completed by the automatic check. Compare the refund on the order page with the payment provider's record; do not make the same refund again.",
    },
    "payments.cancel_refund_order_open": {
      title: "A cancel's refund was made but the order is not canceled",
      description:
        "The {{amount}} cancel refund ({{reference}}, {{provider}}) for order {{cart}} was made, but the order is still open. Cancel the order; do not ship it.",
    },
    "payments.shelf_restored": {
      title: "A temporary stock raise was taken back",
      description: "The stock raised for cart {{cart}} was lowered again; check the stock counts.",
    },
    "orders.new_order": {
      title: "New order: #{{number}}",
      description: "For {{total}}. See it under Orders.",
    },
    "orders.canceled": {
      title: "Order cancelled: #{{number}}",
      description: "For {{total}}. Do not ship it; if it was paid, check its refund.",
    },
    "returns.requested": {
      title: "New return request: #{{number}}",
      description: "Review it under Orders > Returns, then approve or refuse it.",
    },
    "wholesale.order_placed": {
      title: "New wholesale order: #{{number}}",
      description: "For {{total}}. See it under Customers > Wholesalers > Orders.",
    },
    "payments.wholesale_price_check": {
      title: "A wholesale cart's payment could not start",
      description:
        "Cart {{cart}} could not be set at the wholesaler's prices now; no payment was taken. Check the wholesale and retail prices of its products.",
    },
    "orders.stock_short": {
      title: "Order #{{number}} is short of stock",
      description:
        "Missing: {{lines}}. Make or source the units; if you cannot, cancel the order and refund it.",
    },
    "orders.fraud_review": {
      title: "#{{number}} held for review (score {{score}})",
      description: "The order looks suspicious and waits for your approval before it ships.",
    },
    "stock.low_stock": {
      title: "Low stock: {{name}}",
      description: "{{available}} left (threshold {{threshold}}).",
    },
    "integrations.account_changed": {
      title: "{{provider}} account details changed",
      description: "{{who}}: {{what}}",
    },
    "payments.orphan_recorded": {
      title: "A {{provider}} payment became no order",
      description: "{{amount}} ({{reference}}) is being refunded automatically.",
    },
    "payments.orphan_refunded": {
      title: "{{provider}} payment refunded",
      description: "{{amount}} ({{reference}}) was given back to the customer.",
    },
    "payments.orphan_refund_failed": {
      title: "{{provider}} payment could not be refunded",
      description: "{{amount}} ({{reference}}) must be refunded by hand in the {{provider}} panel.",
    },
    "payments.orphan_order_exists": {
      title: "{{provider}} payment not refunded: it has an order",
      description:
        "{{amount}} ({{reference}}) was listed to be refunded, but order {{order}} was placed with it. The automatic refund was stopped; check the order and the payment, do not refund it.",
    },
    "webhooks.disabled": {
      title: "The {{host}} webhook subscription was turned off",
      description: "Eight deliveries in a row failed; turn it on again in Settings > External API.",
    },
    "exchange_rates.refresh_failed": {
      title: "Today's {{currency}} rate could not be taken",
      description: "International prices stay at the last rate; it is tried again tomorrow.",
    },
    "accounting.sync_stopped": {
      title: "A {{source}} could not be sent to the accounting program",
      description: "It was tried many times; try it again from Settings > Accounting.",
    },
    "support.reply": {
      title: "Your support request has a reply (#{{number}})",
      description: "{{subject}}. Read and answer it under Settings > Support.",
    },
    "support_access.started": {
      title: "Platform support signed in to your panel ({{operator}})",
      description:
        "Reason: {{reason}}. The session ends at {{ends_at}}; you can end it under Settings > Security.",
    },
    "migration.not_found_seen": {
      title: "{{count}} addresses answered 404 since cutover",
      description:
        "{{known}} were the old site's known addresses; decide a 301 or 410 in Settings > Migration.",
    },
    "booking.confirm_failed": {
      title: "Order #{{order}}'s booking could not be confirmed",
      description:
        "The payment was taken but the departure has no places left. Talk to the customer, then move the date or refund.",
    },
    "booking.travelers_attach_failed": {
      title: "Order #{{order}}'s travelers could not be added to its booking",
      description:
        "The booking stands but shows no travelers. Ask the customer for their travelers' details.",
    },
    "booking.refund_by_hand": {
      title: "Order #{{order}}'s cancelled booking is to be refunded by hand",
      description:
        "The places were given back but no money was sent (a bank transfer, cash on delivery, a gift card or a share above what was paid). Refund it by hand from the order's page.",
    },
    "booking.cash_share_by_hand": {
      title: "Order #{{order}}'s cancelled departure's share is to be refunded by hand",
      description:
        "Cash on delivery was recorded for the whole order; the cancelled departure's share is {{amount}} TL. If the courier collected the whole order, refund the departure's share from the order's page; if not, refund nothing.",
    },
    "booking.departure_refund_given_up": {
      title: "Order #{{order}}'s booking on a cancelled departure could not be refunded",
      description:
        "Every try today failed; the booking and the money stand as they were. See the order's page; it is tried again tomorrow.",
    },
    "einvoice.issue_stopped": {
      title: "Order #{{order}}'s invoice could not be issued",
      description:
        "It will not be tried again on its own; see the invoice card on the order's page.",
    },
    "einvoice.expense_voucher_due": {
      title: "Issue a gider pusulası for order #{{order}}'s return",
      description:
        "For the goods and quantities returned only, naming the first invoice; the draft is on the order's invoice card.",
    },
    "einvoice.return_invoice_due": {
      title: "Record the company's return invoice for order #{{order}}",
      description:
        "The buying company issues a return invoice; once it comes, enter its number on the order's invoice card.",
    },
    "einvoice.return_needed": {
      title: "Canceled order #{{order}}'s invoice stands",
      description:
        "If your own program issued it, cancel it there (an e-Arşiv within 8 days of reaching the buyer). Past that, or for an e-Fatura, correct the books with the proper document.",
    },
    "returns.refund_deadline_near": {
      title: "Order #{{order}}'s return must be refunded by {{due}}",
      description:
        "The money is due within 14 days of the parcel's handover to the return carrier (or, if unknown, its arrival). Receive and refund it from the return requests list.",
    },
    "payments.statement_mismatch": {
      title: "The {{provider}} statement of {{day}} does not agree",
      description: "{{count}} differences, listed in Reports > Finance.",
    },
    // adr/0051: payment links
    "payment_links.paid": {
      title: "Payment link {{number}} was paid ({{total}})",
      description: "The order is in Orders.",
    },
    "payment_links.prices_changed": {
      title: "Payment link {{number}}: prices changed",
      description:
        "The customer could not pay. Make a new link at today's prices under Orders > Payment links.",
    },
    "payment_links.out_of_stock": {
      title: "Payment link {{number}}: an item is out of stock",
      description:
        "The customer could not pay. Update the stock, or cancel the link and make a new one.",
    },
    "payment_links.paid_on_delivery": {
      title: "Payment link {{number}}: order placed ({{total}})",
      description: "Payment is taken at the door; the order is in Orders.",
    },
    "payment_links.needs_review": {
      title: "Payment link {{number}}: check the order",
      description:
        "An unexpected order came from this link. Check in Orders whether the link was paid twice.",
    },
  },
}

const fill = (text: string, params: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{\{(\w+)\}\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole
  )

/** An alert's title and description in the shop's language; an unknown key reads as itself. */
export function notificationText(
  key: string,
  params: Readonly<Record<string, string | number>>,
  locale: MessageLocale = NOTIFICATION_LOCALE
): AlertText {
  const messages = NOTIFICATION_MESSAGES[locale]
  const text = Object.hasOwn(messages, key) ? messages[key] : undefined
  return text
    ? { title: fill(text.title, params), description: fill(text.description, params) }
    : { title: key, description: "" }
}

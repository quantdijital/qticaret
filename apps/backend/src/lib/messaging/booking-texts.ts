/**
 * What a dated order's e-mails say (adr/0076 §8, Ek D7b): the booking's
 * confirmation with its voucher, the reminder before a departure, a
 * departure cancelled by the shopper or staff, and one the shop called
 * off. Part of the message catalog (`texts.ts`).
 */
export const BOOKING_TEXTS: Readonly<Record<string, string>> = {
  "booking_confirmed.subject": "Rezervasyonunuz onaylandı #{{number}}",
  "booking_confirmed.preheader": "Kalkış bilgileri, iptal koşulları ve voucher bu e-postada.",
  "booking_confirmed.heading": "{{name}}, rezervasyonunuz onaylandı",
  "booking_confirmed.intro":
    "#{{number}} numaralı siparişinizdeki rezervasyon {{shop}} tarafından onaylandı. Kalkış bilgileri aşağıda; voucher'ınızı yazdırabilir ya da telefonunuzda gösterebilirsiniz.",
  "booking_confirmed.voucher": "Voucher'ı aç",
  "booking_confirmed.voucher_note":
    "Voucher üzerindeki doğrulama kodunu kimseyle paylaşmayın; kalkışta görevliye gösterin.",
  // Ek basit yol: the shop runs without vouchers; its own note, else this one
  "booking_confirmed.preheader_simple": "Kalkış bilgileri ve iptal koşulları bu e-postada.",
  "booking_confirmed.intro_simple":
    "#{{number}} numaralı siparişinizdeki rezervasyon {{shop}} tarafından onaylandı. Kalkış bilgileri aşağıda.",
  "booking.voucher_off_note":
    "Rezervasyon ayrıntıları için sizinle telefon veya e-posta ile iletişime geçeceğiz.",
  "booking.departure": "{{title}}",
  "booking.when": "Kalkış: {{when}}",
  "booking.meeting_point": "Buluşma yeri: {{place}}",
  "booking.units": "Katılımcı: {{count}} kişi",
  "booking.terms_title": "İptal koşulları",
  "booking.term_free": "Kalkıştan {{days}} gün ve daha önce: kesinti yok",
  "booking.term_fee": "Kalkıştan {{days}} gün ve daha önce: %{{percent}} kesinti",
  "booking.term_free_today": "Kalkış gününe kadar: kesinti yok",
  "booking.term_fee_today": "Kalkış gününe kadar: %{{percent}} kesinti",
  "booking.terms_none":
    "Bu rezervasyon hesabınızdan iptal edilemez; değişiklik için mağazayla iletişime geçin.",
  "booking.terms_how": "İptali sipariş sayfanızdan yapabilirsiniz; iade tutarı orada gösterilir.",
  "booking.terms_contact":
    "İptal ve değişiklik için mağazayla telefon ya da e-postayla iletişime geçin.",
  "booking_reminder.subject": "Kalkışınız yaklaşıyor: {{when}}",
  "booking_reminder.preheader": "#{{number}} numaralı siparişinizin kalkış bilgileri.",
  "booking_reminder.heading": "{{name}}, kalkışınız yaklaşıyor",
  "booking_reminder.intro":
    "{{shop}} ile rezervasyonunuzu hatırlatmak isteriz. Kalkış bilgileri aşağıda; voucher'ınızı yanınızda bulundurun.",
  "booking_reminder.preheader_simple": "#{{number}} numaralı siparişinizin kalkış bilgileri.",
  "booking_reminder.intro_simple":
    "{{shop}} ile rezervasyonunuzu hatırlatmak isteriz. Kalkış bilgileri aşağıda.",
  "booking_cancelled.subject": "Rezervasyonunuz iptal edildi #{{number}}",
  "booking_cancelled.preheader": "İptal edilen kalkış ve iade bilgisi bu e-postada.",
  "booking_cancelled.heading": "{{name}}, rezervasyonunuz iptal edildi",
  "booking_cancelled.intro":
    "#{{number}} numaralı siparişinizdeki aşağıdaki kalkış iptal edildi ve yeriniz serbest bırakıldı.",
  "booking_departure_cancelled.subject": "Kalkış iptal edildi #{{number}}",
  "booking_departure_cancelled.preheader": "Ödediğiniz tutarın tamamı iade ediliyor.",
  "booking_departure_cancelled.heading": "{{name}}, kalkış iptal edildi",
  "booking_departure_cancelled.intro":
    "Üzgünüz, {{shop}} aşağıdaki kalkışı iptal etti. Bu kalkış için ödediğiniz tutarın tamamı iade ediliyor; sizin bir şey yapmanız gerekmiyor.",
  "booking.refund": "İade tutarı: {{amount}}",
  "booking.refund_card":
    "İade ödeme yaptığınız karta gönderilir; bankanıza göre hesabınıza geçmesi birkaç iş günü sürebilir.",
  "booking.refund_none": "Bu kalkış için iade edilecek bir tutar yok.",
  "booking.refund_by_hand":
    "Ödemeniz kart dışında bir yolla alındığından iade mağaza tarafından ayrıca yapılacak; mağaza sizinle iletişime geçecek.",
  "booking.view_order": "Siparişi görüntüle",
}

/** The same in English (docs/24 §3 E, E2), key for key. */
export const BOOKING_TEXTS_EN: Readonly<Record<string, string>> = {
  "booking_confirmed.subject": "Your booking is confirmed #{{number}}",
  "booking_confirmed.preheader":
    "Departure details, cancellation terms and your voucher are in this e-mail.",
  "booking_confirmed.heading": "{{name}}, your booking is confirmed",
  "booking_confirmed.intro":
    "{{shop}} has confirmed the booking in your order #{{number}}. The departure details are below; you can print your voucher or show it on your phone.",
  "booking_confirmed.voucher": "Open voucher",
  "booking_confirmed.voucher_note":
    "Do not share the verification code on the voucher with anyone; show it to the staff at departure.",
  "booking_confirmed.preheader_simple":
    "Departure details and cancellation terms are in this e-mail.",
  "booking_confirmed.intro_simple":
    "{{shop}} has confirmed the booking in your order #{{number}}. The departure details are below.",
  "booking.voucher_off_note": "We will contact you by phone or e-mail with the booking details.",
  "booking.departure": "{{title}}",
  "booking.when": "Departure: {{when}}",
  "booking.meeting_point": "Meeting point: {{place}}",
  "booking.units": "Participants: {{count}}",
  "booking.terms_title": "Cancellation terms",
  "booking.term_free": "{{days}} days or more before departure: no fee",
  "booking.term_fee": "{{days}} days or more before departure: {{percent}}% fee",
  "booking.term_free_today": "Until the day of departure: no fee",
  "booking.term_fee_today": "Until the day of departure: {{percent}}% fee",
  "booking.terms_none":
    "This booking cannot be cancelled from your account; contact the shop to change it.",
  "booking.terms_how": "You can cancel from your order page; the refund amount is shown there.",
  "booking.terms_contact": "To cancel or change your booking, contact the shop by phone or e-mail.",
  "booking_reminder.subject": "Your departure is coming up: {{when}}",
  "booking_reminder.preheader": "Departure details for your order #{{number}}.",
  "booking_reminder.heading": "{{name}}, your departure is coming up",
  "booking_reminder.intro":
    "{{shop}} would like to remind you of your booking. The departure details are below; keep your voucher with you.",
  "booking_reminder.preheader_simple": "Departure details for your order #{{number}}.",
  "booking_reminder.intro_simple":
    "{{shop}} would like to remind you of your booking. The departure details are below.",
  "booking_cancelled.subject": "Your booking has been cancelled #{{number}}",
  "booking_cancelled.preheader": "The cancelled departure and refund details are in this e-mail.",
  "booking_cancelled.heading": "{{name}}, your booking has been cancelled",
  "booking_cancelled.intro":
    "The departure below in your order #{{number}} has been cancelled and your place released.",
  "booking_departure_cancelled.subject": "Departure cancelled #{{number}}",
  "booking_departure_cancelled.preheader": "The full amount you paid is being refunded.",
  "booking_departure_cancelled.heading": "{{name}}, your departure has been cancelled",
  "booking_departure_cancelled.intro":
    "We are sorry: {{shop}} has cancelled the departure below. The full amount you paid for it is being refunded; you do not need to do anything.",
  "booking.refund": "Refund amount: {{amount}}",
  "booking.refund_card":
    "The refund goes to the card you paid with; depending on your bank it may take a few working days to appear.",
  "booking.refund_none": "There is no amount to refund for this departure.",
  "booking.refund_by_hand":
    "As your payment was not taken by card, the shop will make the refund separately and will contact you.",
  "booking.view_order": "View order",
}

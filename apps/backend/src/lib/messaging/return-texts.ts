/**
 * What a return or exchange request's messages say (F9.4, adr/0032), by
 * key: part of the message catalog (`texts.ts`). A key ending in
 * `.return` or `.exchange` is read by the request's kind.
 */
export const RETURN_TEXTS: Readonly<Record<string, string>> = {
  "returns.lines": "Talepteki ürünler",
  // `{talep_türü}` in a shop's own text (adr/0036 Ek 2026-11-10)
  "returns.kind.return": "iade",
  "returns.kind.exchange": "değişim",
  "return_requested.subject.return": "İade talebiniz alındı (#{{number}})",
  "return_requested.subject.exchange": "Değişim talebiniz alındı (#{{number}})",
  "return_requested.preheader": "{{shop}} talebinizi inceleyecek.",
  "return_requested.heading.return": "{{name}}, iade talebinizi aldık",
  "return_requested.heading.exchange": "{{name}}, değişim talebinizi aldık",
  "return_requested.intro.return":
    "#{{number}} numaralı siparişiniz için iade talebinizi aldık. İnceleyip size haber vereceğiz.",
  "return_requested.intro.exchange":
    "#{{number}} numaralı siparişiniz için değişim talebinizi aldık. İnceleyip size haber vereceğiz.",
  "return_approved.subject.return": "İade talebiniz onaylandı (#{{number}})",
  "return_approved.subject.exchange": "Değişim talebiniz onaylandı (#{{number}})",
  "return_approved.preheader": "{{shop}} talebinizi onayladı.",
  "return_approved.heading.return": "{{name}}, iadeniz onaylandı",
  "return_approved.heading.exchange": "{{name}}, değişiminiz onaylandı",
  "return_approved.intro.return":
    "#{{number}} numaralı siparişinizdeki ürünleri geri gönderebilirsiniz. Ürünler bize ulaşıp kontrol edildikten sonra ödemeniz iade edilir.",
  "return_approved.intro.exchange":
    "#{{number}} numaralı siparişinizdeki ürünleri geri gönderebilirsiniz. Ürünler bize ulaştığında yenileri yola çıkar.",
  "return_approved.code_title": "İade kargosu",
  // adr/0031 Ek 2026-11-26: the shop's one contracted return code, said at any branch
  "return_approved.contracted":
    "İade paketinizi {{carrier}} şubesine verin ve gönderirken '{{code}}' anlaşmalı iade kodunu söyleyin. Kargo ücreti ödemezsiniz.",
  "return_approved.code": "Koliyi kargo şubesine teslim ederken bu kodu söyleyin: {{code}}",
  "return_approved.no_code":
    "Ürünleri nasıl göndereceğinizle ilgili mağaza sizinle iletişime geçecek.",
  "return_refunded.subject.return": "İadeniz yapıldı (#{{number}})",
  "return_refunded.subject.exchange": "Değişim farkınız iade edildi (#{{number}})",
  "return_refunded.preheader": "{{shop}} ödemenizi iade etti.",
  "return_refunded.heading.return": "{{name}}, iadeniz yapıldı",
  "return_refunded.heading.exchange": "{{name}}, farkınız iade edildi",
  "return_refunded.intro.return":
    "#{{number}} numaralı siparişinizden iade ettiğiniz ürünlerin ödemesini geri gönderdik.",
  "return_refunded.intro.exchange":
    "#{{number}} numaralı siparişinizdeki değişimin farkını geri gönderdik.",
  "return_refunded.amount": "İade tutarı",
  "return_refunded.when": "Tutarın kartınıza yansıması bankanıza göre birkaç iş günü sürebilir.",
  "return_refunded.refused_note":
    "Kabul edilmeyen ürünler (koruyucu ambalajı açılmış) bu tutara dahil değildir.",
  // adr/0032 Ek 2026-11-03: units refused at receipt, a sealed good opened (MSY md. 15/1-ç)
  "return_refused.subject.return": "İadenizde kabul edilmeyen ürünler var (#{{number}})",
  "return_refused.subject.exchange": "Değişiminizde kabul edilmeyen ürünler var (#{{number}})",
  "return_refused.preheader": "{{shop}} gönderdiğiniz ürünleri kontrol etti.",
  "return_refused.heading.return": "{{name}}, iade ettiğiniz ürünleri kontrol ettik",
  "return_refused.heading.exchange": "{{name}}, değişim için gönderdiğiniz ürünleri kontrol ettik",
  "return_refused.intro.return":
    "#{{number}} numaralı siparişinizden iade ettiğiniz ürünler bize ulaştı. Aşağıdaki ürünleri kabul edemedik; bu ürünlerin bedeli iade edilmez.",
  "return_refused.intro.exchange":
    "#{{number}} numaralı siparişinizden değişim için gönderdiğiniz ürünler bize ulaştı. Aşağıdaki ürünleri kabul edemedik; bu ürünler değiştirilmez.",
  "return_refused.lines": "Kabul edilmeyen ürünler",
  "return_refused.reason.unsealed":
    "Neden: koruyucu ambalajı açılmış; sağlık ve hijyen açısından iadesi uygun değil",
  "return_refused.goods":
    "Bu ürünler sizindir. Ücreti mağazaya ait olmak üzere adresinize geri gönderilebilir ya da mağazadan teslim alabilirsiniz. Hangisini istediğinizi bize bildirin.",
  "return_refused.rest.return": "Kabul ettiğimiz diğer ürünlerin ödemesi ayrıca iade edilecek.",
  "return_refused.rest.exchange": "Kabul ettiğimiz diğer ürünler için değişim sürüyor.",
  // An approval taken back before anything came back (order #691)
  "return_canceled.subject.return": "İade talebiniz iptal edildi (#{{number}})",
  "return_canceled.subject.exchange": "Değişim talebiniz iptal edildi (#{{number}})",
  "return_canceled.preheader": "{{shop}} talebinizi iptal etti; ürün göndermenize gerek yok.",
  "return_canceled.heading.return": "{{name}}, iade talebiniz iptal edildi",
  "return_canceled.heading.exchange": "{{name}}, değişim talebiniz iptal edildi",
  "return_canceled.intro.return":
    "#{{number}} numaralı siparişinizdeki iade talebiniz iptal edildi. Lütfen ürünleri kargoya vermeyin.",
  "return_canceled.intro.exchange":
    "#{{number}} numaralı siparişinizdeki değişim talebiniz iptal edildi. Lütfen ürünleri kargoya vermeyin.",
  "return_canceled.again":
    "Ürünleri yine de iade etmek ya da değiştirmek isterseniz süre içinde sipariş sayfanızdan yeni talep oluşturabilirsiniz. Bu iptal size bir hata gibi geldiyse bizimle iletişime geçin.",
}

/** The same in English (docs/24 §3 E, E2), key for key. */
export const RETURN_TEXTS_EN: Readonly<Record<string, string>> = {
  "returns.lines": "Items in the request",
  "returns.kind.return": "return",
  "returns.kind.exchange": "exchange",
  "return_requested.subject.return": "We've received your return request (#{{number}})",
  "return_requested.subject.exchange": "We've received your exchange request (#{{number}})",
  "return_requested.preheader": "{{shop}} will review your request.",
  "return_requested.heading.return": "{{name}}, we've received your return request",
  "return_requested.heading.exchange": "{{name}}, we've received your exchange request",
  "return_requested.intro.return":
    "We've received your return request for order #{{number}}. We'll review it and let you know.",
  "return_requested.intro.exchange":
    "We've received your exchange request for order #{{number}}. We'll review it and let you know.",
  "return_approved.subject.return": "Your return request has been approved (#{{number}})",
  "return_approved.subject.exchange": "Your exchange request has been approved (#{{number}})",
  "return_approved.preheader": "{{shop}} has approved your request.",
  "return_approved.heading.return": "{{name}}, your return has been approved",
  "return_approved.heading.exchange": "{{name}}, your exchange has been approved",
  "return_approved.intro.return":
    "You can send back the items from your order #{{number}}. Your payment is refunded once they reach us and are checked.",
  "return_approved.intro.exchange":
    "You can send back the items from your order #{{number}}. The replacements are sent once they reach us.",
  "return_approved.code_title": "Return shipping",
  "return_approved.contracted":
    "Hand your return parcel to a {{carrier}} branch and quote the contracted return code '{{code}}' when sending it. You pay no shipping.",
  "return_approved.code":
    "Quote this code when handing the parcel to the carrier's branch: {{code}}",
  "return_approved.no_code": "The shop will contact you about how to send the items.",
  "return_refunded.subject.return": "Your refund has been made (#{{number}})",
  "return_refunded.subject.exchange": "Your exchange difference has been refunded (#{{number}})",
  "return_refunded.preheader": "{{shop}} has refunded your payment.",
  "return_refunded.heading.return": "{{name}}, your refund has been made",
  "return_refunded.heading.exchange": "{{name}}, your difference has been refunded",
  "return_refunded.intro.return":
    "We've refunded the payment for the items you returned from order #{{number}}.",
  "return_refunded.intro.exchange":
    "We've refunded the difference for the exchange in your order #{{number}}.",
  "return_refunded.amount": "Refund amount",
  "return_refunded.when":
    "Depending on your bank, it may take a few working days for the amount to appear on your card.",
  "return_refunded.refused_note":
    "Items not accepted (protective packaging opened) are not included in this amount.",
  "return_refused.subject.return": "Some items in your return were not accepted (#{{number}})",
  "return_refused.subject.exchange": "Some items in your exchange were not accepted (#{{number}})",
  "return_refused.preheader": "{{shop}} has checked the items you sent.",
  "return_refused.heading.return": "{{name}}, we've checked the items you returned",
  "return_refused.heading.exchange": "{{name}}, we've checked the items you sent for exchange",
  "return_refused.intro.return":
    "The items you returned from order #{{number}} have reached us. We could not accept the items below; their price is not refunded.",
  "return_refused.intro.exchange":
    "The items you sent for exchange from order #{{number}} have reached us. We could not accept the items below; they will not be exchanged.",
  "return_refused.lines": "Items not accepted",
  "return_refused.reason.unsealed":
    "Reason: protective packaging opened; it cannot be returned for health and hygiene reasons",
  "return_refused.goods":
    "These items are yours. They can be sent back to your address at the shop's expense, or you can collect them from the shop. Let us know which you prefer.",
  "return_refused.rest.return":
    "The payment for the other items we accepted will be refunded separately.",
  "return_refused.rest.exchange": "The exchange for the other items we accepted is in progress.",
  "return_canceled.subject.return": "Your return request has been cancelled (#{{number}})",
  "return_canceled.subject.exchange": "Your exchange request has been cancelled (#{{number}})",
  "return_canceled.preheader":
    "{{shop}} has cancelled your request; you do not need to send any items.",
  "return_canceled.heading.return": "{{name}}, your return request has been cancelled",
  "return_canceled.heading.exchange": "{{name}}, your exchange request has been cancelled",
  "return_canceled.intro.return":
    "Your return request for order #{{number}} has been cancelled. Please do not send the items.",
  "return_canceled.intro.exchange":
    "Your exchange request for order #{{number}} has been cancelled. Please do not send the items.",
  "return_canceled.again":
    "If you still want to return or exchange the items, you can open a new request from your order page within the time allowed. If this cancellation seems a mistake, contact us.",
}

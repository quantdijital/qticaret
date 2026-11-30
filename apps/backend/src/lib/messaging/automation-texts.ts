/**
 * What the ready-made marketing automations' e-mails say (docs/27 M4), in
 * Turkish and English. Part of the message catalog (`texts.ts`); the shop
 * may reword the subject, preheader, heading and intro.
 */
export const AUTOMATION_TEXTS: Readonly<Record<string, string>> = {
  "automation.coupon": "Size özel kod",
  "automation.coupon_note": "Kodu ödeme adımında girin. Kampanyanın koşulları mağazada yazılıdır.",
  "automation_welcome.subject": "{{shop}} ailesine hoş geldiniz",
  "automation_welcome.preheader": "Bültenimize katıldığınız için teşekkürler.",
  "automation_welcome.heading": "Hoş geldiniz, {{name}}",
  "automation_welcome.intro":
    "{{shop}} bültenine katıldığınız için teşekkür ederiz. Yeni ürünlerden ve kampanyalardan ilk siz haberdar olacaksınız.",
  "automation_welcome.button": "Mağazayı gezin",
  "automation_review.subject": "Siparişinizi değerlendirir misiniz? (#{{number}})",
  "automation_review.preheader": "Yorumunuz diğer alışveriş yapanlara yol gösterir.",
  "automation_review.heading": "{{name}}, ürünlerinizden memnun musunuz?",
  "automation_review.intro":
    "#{{number}} numaralı siparişiniz size ulaştı. Birkaç cümlelik yorumunuz hem bize hem de diğer müşterilerimize çok yardımcı olur.",
  "automation_review.button": "Değerlendir",
  "automation_winback.subject": "Sizi özledik",
  "automation_winback.preheader": "{{shop}} mağazasında sizin için yenilikler var.",
  "automation_winback.heading": "{{name}}, sizi özledik",
  "automation_winback.intro":
    "Bir süredir uğramadınız. {{shop}} mağazasında yeni ürünler ve kampanyalar sizi bekliyor.",
  "automation_winback.button": "Yeniliklere göz atın",
  "automation_price_drop.subject": "Listenizdeki ürünün fiyatı düştü",
  "automation_price_drop.preheader": "{{product}} artık daha uygun.",
  "automation_price_drop.heading": "{{product}} için fiyat düştü",
  "automation_price_drop.intro":
    "İstek listenize eklediğiniz {{product}} şimdi daha uygun fiyatla {{shop}} mağazasında.",
  "automation_price_drop.before": "Önceki fiyat",
  "automation_price_drop.now": "Şimdiki fiyat",
  "automation_price_drop.button": "Ürüne git",
  "automation_price_drop.note":
    "Fiyatlar ve stok değişebilir; geçerli fiyat ödeme adımında görünür.",
}

export const AUTOMATION_TEXTS_EN: Readonly<Record<string, string>> = {
  "automation.coupon": "Your code",
  "automation.coupon_note": "Enter the code at checkout. The offer's terms are on the store.",
  "automation_welcome.subject": "Welcome to {{shop}}",
  "automation_welcome.preheader": "Thank you for joining our newsletter.",
  "automation_welcome.heading": "Welcome, {{name}}",
  "automation_welcome.intro":
    "Thank you for joining the {{shop}} newsletter. You will be the first to hear about new products and offers.",
  "automation_welcome.button": "Visit the store",
  "automation_review.subject": "How was your order? (#{{number}})",
  "automation_review.preheader": "Your review helps other shoppers.",
  "automation_review.heading": "{{name}}, are you happy with your products?",
  "automation_review.intro":
    "Your order #{{number}} has reached you. A few words from you help us and our other customers a lot.",
  "automation_review.button": "Write a review",
  "automation_winback.subject": "We miss you",
  "automation_winback.preheader": "There is something new for you at {{shop}}.",
  "automation_winback.heading": "{{name}}, we miss you",
  "automation_winback.intro":
    "It has been a while. New products and offers are waiting for you at {{shop}}.",
  "automation_winback.button": "See what's new",
  "automation_price_drop.subject": "A product on your wishlist is cheaper now",
  "automation_price_drop.preheader": "{{product}} costs less now.",
  "automation_price_drop.heading": "{{product}} is cheaper now",
  "automation_price_drop.intro":
    "{{product}}, which you added to your wishlist, now costs less at {{shop}}.",
  "automation_price_drop.before": "Previous price",
  "automation_price_drop.now": "Price now",
  "automation_price_drop.button": "Go to product",
  "automation_price_drop.note":
    "Prices and stock may change; the price that applies is shown at checkout.",
}

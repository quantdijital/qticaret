import type { PanelMapEntry } from "./types"

/**
 * Eklentiler's parts (2026-12-12): what moved out of Ayarlar onto an
 * extension's own page (`/extensions/<id>`) or a category of the list
 * (`/extensions?category=`), with the words the old settings screens were
 * found by.
 */
export const EXTENSION_ENTRIES = [
  {
    key: "extensions.payments",
    parent: "extensions",
    path: "/extensions",
    search: { category: "payments" },
    label: "extensions.categories.payments",
    keywords: {
      tr: [
        "ödeme yöntemleri",
        "ödeme ayarları",
        "sanal pos",
        "ödeme sağlayıcısı",
        "paytr",
        "iyzico",
        "kart ile ödeme",
        "3d secure",
      ],
      en: [
        "payment methods",
        "payment settings",
        "payment provider",
        "card processor",
        "paytr",
        "iyzico",
        "card payments",
      ],
    },
    help: {
      tr: "Müşterinin nasıl ödeyeceği: kart sağlayıcıları (PayTR, iyzico), taksit, havale/EFT ve kapıda ödeme.",
      en: "How customers pay: card providers (PayTR, iyzico), installments, bank transfer and cash on delivery.",
    },
  },
  {
    key: "extensions.installments",
    parent: "extensions",
    path: "/extensions/installments",
    label: "extensions.items.installments.name",
    keywords: {
      tr: ["taksit", "vade farkı", "taksit seçenekleri", "peşin fiyatına taksit"],
      en: ["installments", "instalment plan", "interest"],
    },
    help: {
      tr: "Kart ödemelerinde sunulan taksit sayıları ve vade farkları.",
      en: "The installment counts and their interest offered on card payments.",
    },
  },
  {
    key: "extensions.bank_transfer",
    parent: "extensions",
    path: "/extensions/bank_transfer",
    label: "extensions.items.bank_transfer.name",
    keywords: {
      tr: ["havale", "eft", "banka hesabı", "iban"],
      en: ["bank transfer", "wire", "iban", "bank account"],
    },
    help: {
      tr: "Havale/EFT için banka hesabı ve IBAN bilgisi; ödeme gelince sipariş onaylanır.",
      en: "The bank account and IBAN for transfers; the order is confirmed once the payment arrives.",
    },
  },
  {
    key: "extensions.cash_on_delivery",
    parent: "extensions",
    path: "/extensions/cash_on_delivery",
    label: "extensions.items.cash_on_delivery.name",
    keywords: {
      tr: ["kapıda ödeme", "kapıda nakit", "kapıda kart", "kapıda ödeme ücreti"],
      en: ["cash on delivery", "cod", "pay on delivery"],
    },
    help: {
      tr: "Kapıda ödemenin açık olup olmadığı, ücreti ve hangi kargolarla sunulduğu.",
      en: "Whether cash on delivery is offered, its fee and the carriers it is offered with.",
    },
  },
  {
    key: "extensions.payment_links",
    parent: "extensions",
    path: "/extensions/payment_links",
    label: "extensions.items.payment_links.name",
    keywords: {
      tr: ["ödeme linki ayarı", "link indirimi", "bağlantı süresi"],
      en: ["payment link settings", "link discount", "link expiry"],
    },
    help: {
      tr: "Ödeme bağlantılarıyla verilen siparişlerde indirim sınırı ve kapıda ödeme.",
      en: "The discount limit and cash on delivery for orders paid by link.",
    },
  },
  {
    key: "extensions.invoicing",
    parent: "extensions",
    path: "/extensions",
    search: { category: "invoicing" },
    label: "extensions.categories.invoicing",
    keywords: {
      tr: [
        "fatura programı",
        "e-fatura",
        "e-arşiv",
        "e-fatura entegratörü",
        "birfatura",
        "paraşüt",
        "fatura serisi",
        "otomatik fatura",
      ],
      en: [
        "invoicing software",
        "e-invoice",
        "e-invoice provider",
        "birfatura",
        "parasut",
        "invoice series",
        "automatic invoice",
      ],
    },
    help: {
      tr: "Faturaları kesen programı (BirFatura, Paraşüt) bağlar; faturanın ne zaman ve hangi seriyle kesileceğini seçersiniz.",
      en: "Connect the program that issues invoices (BirFatura, Paraşüt) and pick when and in which series they are issued.",
    },
  },
  {
    key: "extensions.accounting_package",
    parent: "extensions",
    path: "/extensions/accounting_package",
    label: "extensions.items.accounting_package.name",
    keywords: {
      tr: ["muhasebeci", "mali müşavir", "muhasebe programı", "aktarım"],
      en: ["accountant", "accounting software", "export"],
    },
    help: {
      tr: "Aylık satış ve iade dökümünün mali müşavire gönderilmesi.",
      en: "The month's sales and refunds sent to the accountant.",
    },
  },
  {
    key: "extensions.marketplaces",
    parent: "extensions",
    path: "/extensions",
    search: { category: "marketplaces" },
    label: "extensions.categories.marketplaces",
    keywords: {
      tr: ["pazaryeri", "trendyol", "n11", "kategori eşleme", "satış kanalı"],
      en: ["marketplace", "trendyol", "n11", "category mapping", "sales channel"],
    },
    help: {
      tr: "Trendyol ve n11 hesapları; ürün, stok, fiyat ve siparişlerin eşitlenmesi.",
      en: "The Trendyol and n11 accounts; products, stock, prices and orders kept in step.",
    },
  },
  {
    key: "extensions.marketing",
    parent: "extensions",
    path: "/extensions",
    search: { category: "marketing" },
    label: "extensions.categories.marketing",
    keywords: {
      tr: [
        "pazarlama ayarı",
        "reklam",
        "meta piksel",
        "facebook piksel",
        "google analytics",
        "dönüşüm kodu",
      ],
      en: [
        "marketing settings",
        "ads",
        "meta pixel",
        "facebook pixel",
        "google analytics",
        "conversion tracking",
      ],
    },
    help: {
      tr: "Google, Meta pikseli, Google Analytics, ürün feed'leri ve otomatik e-postalar.",
      en: "Google, the Meta pixel, Google Analytics, product feeds and automated e-mails.",
    },
  },
  {
    key: "extensions.product_feeds",
    parent: "extensions",
    path: "/extensions/product_feeds",
    label: "extensions.items.product_feeds.name",
    keywords: {
      tr: ["ürün akışı", "google merchant", "xml", "akakçe", "cimri", "katalog akışı"],
      en: ["product feed", "google merchant", "xml feed", "catalog feed"],
    },
    help: {
      tr: "Google Merchant ve fiyat karşılaştırma siteleri için ürün akışları.",
      en: "Product feeds for Google Merchant and price comparison sites.",
    },
  },
  {
    key: "extensions.abandoned_cart",
    parent: "extensions",
    path: "/extensions/abandoned_cart",
    label: "extensions.items.abandoned_cart.name",
    keywords: {
      tr: ["sepet hatırlatma", "terk edilen sepet e-postası", "sepet indirimi"],
      en: ["cart reminder", "abandoned cart email", "cart discount"],
    },
    help: {
      tr: "Sepetini bırakan müşteriye hatırlatmanın ne zaman ve hangi indirimle gideceği.",
      en: "When a reminder goes to a customer who left their cart, and with what discount.",
    },
  },
  {
    key: "extensions.bulk_messages",
    parent: "extensions",
    path: "/extensions/bulk_messages",
    label: "extensions.items.bulk_messages.name",
    keywords: {
      tr: ["izinli liste", "ileti izni", "iys", "abonelikten çık"],
      en: ["opt-in list", "consent", "unsubscribe"],
    },
    help: {
      tr: "Toplu e-posta ve SMS için günlük sınır, gönderim saatleri ve abonelikten çıkış.",
      en: "The daily limit, sending hours and unsubscribing for bulk e-mail and SMS.",
    },
  },
  {
    key: "extensions.catalog",
    parent: "extensions",
    path: "/extensions",
    search: { category: "catalog" },
    label: "extensions.categories.catalog",
    keywords: {
      tr: [
        "özellik aç",
        "özellik kapat",
        "modül",
        "koleksiyon aç",
        "toptan satış aç",
        "tarihli ürün",
        "dijital ürün",
      ],
      en: ["turn on feature", "feature flags", "modules", "collections", "wholesale"],
    },
    help: {
      tr: "Mağazanın katalog özellikleri (koleksiyon, toptan satış, tarihli ve dijital ürün, ek seçenek) açılıp kapanır.",
      en: "Turn the shop's catalog features on or off (collections, wholesale, dated and digital products, add-ons).",
    },
  },
  {
    key: "extensions.ai_credits",
    parent: "extensions",
    path: "/extensions/ai_credits",
    search: { part: "setup" },
    label: "extensions.items.ai_credits.name",
    keywords: {
      tr: ["yapay zeka", "yapay zeka kredisi", "kredi yükle", "yapay zeka kullanımı", "maliyet"],
      en: ["ai", "ai credits", "top up", "ai usage", "cost"],
    },
    help: {
      tr: "Yapay zekâ kredisi, bu ayki kullanım ve görev, kişi, gün kırılımında kullanım raporu.",
      en: "AI credits, this month's use and the usage report by task, person and day.",
    },
  },
  {
    key: "extensions.ai_assistant",
    parent: "extensions",
    path: "/extensions/ai_assistant",
    search: { part: "setup" },
    label: "extensions.items.ai_assistant.name",
    keywords: {
      tr: ["yardımcı", "sohbet", "mağaza notları", "yapay zeka notları", "hitap"],
      en: ["assistant", "chat", "shop notes", "ai notes"],
    },
    help: {
      tr: "Panel yardımcısını açar, her konuşmada okuduğu mağaza notlarını düzenlersiniz.",
      en: "Turn on the panel assistant and edit the shop notes it reads on every turn.",
    },
  },
  {
    key: "extensions.ai_writing",
    parent: "extensions",
    path: "/extensions/ai_writing",
    search: { part: "setup" },
    label: "extensions.items.ai_writing.name",
    keywords: {
      tr: ["marka dili", "yazım tonu", "üslup", "yönerge", "sahne", "otomatik açıklama"],
      en: ["brand voice", "tone", "style guide", "scenes", "product copy"],
    },
    help: {
      tr: "Yapay zekânın yazarken uyacağı marka dili, ürün görselleri için sahneler ve önerilerin kullanılma oranı.",
      en: "The brand voice AI follows when it writes, scenes for product images and how often suggestions are used.",
    },
  },
] satisfies readonly PanelMapEntry[]

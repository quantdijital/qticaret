import type { PanelMapEntry } from "./types"

/**
 * Menu items that were settings until 2026-12-12 (the owner: "ayarlarda
 * değil, sidebarda"): Kargo ve teslimat with its tabs and KDV oranları
 * under Satış, Ürün özellikleri under Katalog.
 */
export const SELLING_ENTRIES = [
  {
    key: "taxes",
    path: "/taxes",
    needs: "settings",
    label: "nav.taxes",
    keywords: {
      tr: ["kdv", "vergi", "vergi oranı", "kdv dahil", "yüzde 20"],
      en: ["vat", "tax", "tax rate", "tax included"],
    },
    help: {
      tr: "Ürünlere uygulanan KDV oranları ve varsayılan oran.",
      en: "The VAT rates applied to products, and the default one.",
    },
  },
  {
    key: "shipping",
    path: "/shipping",
    needs: "settings",
    label: "nav.shipping",
    keywords: {
      tr: ["kargo", "teslimat", "gönderim", "kargo firması", "kargo ayarları"],
      en: ["shipping", "delivery", "carrier", "shipping settings"],
    },
    help: {
      tr: "Kargo firmaları, gönderim seçenekleri ve ücretleri, iade ve depolar.",
      en: "Carriers, delivery options and rates, returns and warehouses.",
    },
  },
  {
    key: "shipping.carriers",
    parent: "shipping",
    path: "/shipping",
    search: { part: "carriers" },
    label: "settings.shipping.tabs.carriers",
    keywords: {
      tr: [
        "aras",
        "yurtiçi",
        "mng",
        "sürat",
        "kargo anlaşması",
        "taşıyıcı vkn",
        "kargo vergi no",
        "irsaliye",
      ],
      en: ["carrier account", "courier", "carrier tax id", "waybill"],
    },
    help: {
      tr: "Anlaşmalı kargo firmalarının hesaplarını bağlar, faturada yazan unvan ve VKN'lerini girersiniz.",
      en: "Connect the carriers' accounts and enter the registered name and tax id invoices carry.",
    },
  },
  {
    key: "shipping.options",
    parent: "shipping",
    path: "/shipping",
    search: { part: "options" },
    label: "settings.shipping.tabs.options",
    keywords: {
      tr: [
        "kargo ücreti",
        "gönderim bedeli",
        "ücretsiz kargo",
        "kargo bedava",
        "teslimat süresi",
        "desi",
        "kargo fiyatı",
        "kargo sınıfı",
        "kargo etiketi",
        "barkod",
      ],
      en: [
        "shipping rate",
        "shipping cost",
        "free shipping",
        "delivery time",
        "parcel size",
        "shipping class",
        "shipping label",
      ],
    },
    help: {
      tr: "Müşteriye sunulan gönderim seçenekleri, kargo ücretleri, ücretsiz kargo sınırı ve kargo sınıfları. Teslim süresi, ücret tablosu, varsayılan paket ve etiket boyutu Gelişmiş bölümündedir.",
      en: "The delivery options customers get, shipping rates, the free shipping threshold and the shipping classes. Delivery time, the price table, the default parcel and the label size are under Advanced.",
    },
  },
  {
    key: "shipping.returns",
    parent: "shipping",
    path: "/shipping",
    search: { part: "returns" },
    label: "settings.shipping.tabs.returns",
    keywords: {
      tr: ["iade süresi", "iade kuralları", "iade kargo", "cayma hakkı", "rezervasyon iptali"],
      en: ["return window", "return rules", "return shipping", "cancellation"],
    },
    help: {
      tr: "İade süresi, iade kargosunu kimin ödediği ve tarihli ürünlerin iptal akışı.",
      en: "The return window, who pays return shipping and dated products' cancellation flow.",
    },
  },
  {
    key: "shipping.locations",
    parent: "shipping",
    path: "/shipping",
    search: { part: "locations" },
    label: "settings.shipping.tabs.locations",
    keywords: {
      tr: ["depo", "mağaza adresi", "çıkış adresi", "stok yeri"],
      en: ["warehouse", "location", "ship from"],
    },
    help: {
      tr: "Ürünlerin tutulduğu ve gönderildiği depolar.",
      en: "The warehouses products are kept in and shipped from.",
    },
  },
  {
    key: "attributes",
    path: "/attributes",
    needs: "settings",
    label: "nav.attributes",
    keywords: {
      tr: ["ürün özelliği", "nitelik", "filtre", "malzeme", "ek seçenek", "kişiselleştirme"],
      en: ["product attribute", "filter", "material", "add-on", "personalisation"],
    },
    help: {
      tr: "Ürünlere eklenen özellikleri (malzeme, uzunluk) ve vitrin filtrelerini tanımlarsınız.",
      en: "Define the attributes products carry (material, length) and the storefront's filters.",
    },
  },
] satisfies readonly PanelMapEntry[]

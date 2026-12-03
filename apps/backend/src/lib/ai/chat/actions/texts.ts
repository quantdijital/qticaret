import type { AssistantLocale } from "../../assistant/tools/types"
import type { CellFormat, Column } from "../blocks"
import type { ActionKind } from "./types"

/**
 * The card's words (adr/0093 Ek 2026-12-04): a closed map in both
 * languages. A card's title, labels and row states are never the model's.
 */

type Words = Readonly<Record<AssistantLocale, string>>

export const ACTION_TITLES: Readonly<Record<ActionKind, Words>> = {
  "products.update_prices": { tr: "Fiyat güncelleme", en: "Price update" },
  "products.update_stock": { tr: "Stok güncelleme", en: "Stock update" },
  "products.set_status": { tr: "Yayın durumu", en: "Publishing status" },
  "products.update_fields": { tr: "Ürün metni düzenleme", en: "Product text edit" },
  "products.assign": { tr: "Kategori, etiket ya da marka", en: "Category, tag or brand" },
  "promotions.create_code": { tr: "İndirim kodu (taslak)", en: "Discount code (draft)" },
  "content.create_draft": { tr: "İçerik taslağı", en: "Content draft" },
  "orders.add_note": { tr: "Siparişe not", en: "Order note" },
}

const COLUMN_WORDS: Readonly<Record<string, Words>> = {
  product: { tr: "Ürün", en: "Product" },
  variant: { tr: "Varyant", en: "Variant" },
  field: { tr: "Alan", en: "Field" },
  before: { tr: "Önce", en: "Before" },
  after: { tr: "Sonra", en: "After" },
  change: { tr: "Değişim", en: "Change" },
  state: { tr: "Durum", en: "State" },
  note: { tr: "Not", en: "Note" },
}

export const columnOf = (key: string, format: CellFormat, locale: AssistantLocale): Column => ({
  key,
  label: COLUMN_WORDS[key]?.[locale] ?? key,
  format,
})

export type RowState = "change" | "unchanged" | "skipped"

const STATE_WORDS: Readonly<Record<RowState, Words>> = {
  change: { tr: "Değişecek", en: "Will change" },
  unchanged: { tr: "Zaten öyle", en: "Already so" },
  skipped: { tr: "Atlanacak", en: "Skipped" },
}
export const stateWord = (state: RowState, locale: AssistantLocale): string =>
  STATE_WORDS[state][locale]

const LABELS = {
  change: { tr: "Değişiklik", en: "Change" },
  rounding: { tr: "Yuvarlama", en: "Rounding" },
  scope: { tr: "Kapsam", en: "Scope" },
  location: { tr: "Depo", en: "Location" },
  new_status: { tr: "Yeni durum", en: "New status" },
  fields: { tr: "Alanlar", en: "Fields" },
  operation: { tr: "İşlem", en: "Operation" },
  target: { tr: "Hedef", en: "Target" },
  code: { tr: "Kod", en: "Code" },
  discount: { tr: "İndirim", en: "Discount" },
  minimum: { tr: "En az sepet", en: "Minimum basket" },
  dates: { tr: "Tarihler", en: "Dates" },
  limit: { tr: "Kullanım sınırı", en: "Usage limit" },
  status: { tr: "Durum", en: "Status" },
  kind: { tr: "Tür", en: "Kind" },
  title: { tr: "Başlık", en: "Title" },
  excerpt: { tr: "Özet", en: "Excerpt" },
  order: { tr: "Sipariş", en: "Order" },
  note: { tr: "Not", en: "Note" },
} as const satisfies Record<string, Words>

export type LabelKey = keyof typeof LABELS
export const label = (key: LabelKey, locale: AssistantLocale): string => LABELS[key][locale]

const WARNINGS = {
  below_cost: {
    tr: "{n} varyantın yeni fiyatı birim maliyetin altında.",
    en: "{n} variants would be priced below their unit cost.",
  },
  large_change: {
    tr: "Değişim %50'den büyük; tabloyu dikkatle kontrol edin.",
    en: "The change is over 50%; check the table carefully.",
  },
  unchanged_some: {
    tr: "{n} ürün zaten bu durumda; değişmeyecek.",
    en: "{n} products are already so and stay as they are.",
  },
  skipped_some: {
    tr: "{n} ürün atlanacak; nedeni tablonun Not sütununda.",
    en: "{n} products are skipped; the Note column says why.",
  },
  publish_gate: {
    tr: "{n} ürün SEO yayın kapısından geçemiyor; taslak kalacak.",
    en: "{n} products do not pass the SEO publishing gate and stay drafts.",
  },
  draft_only: {
    tr: "Taslak olarak oluşturulur; yayımlamak için ilgili ekrandan açın.",
    en: "It is created as a draft; turn it on from its screen.",
  },
  internal_note: {
    tr: "Not ekip içidir; müşteriye gönderilmez.",
    en: "The note is internal; the customer is not sent it.",
  },
  all_products: {
    tr: "Mağazadaki tüm ürünler etkilenir.",
    en: "Every product of the shop is affected.",
  },
  new_tag: {
    tr: "Bu adla bir etiket yok; onaylanınca oluşturulur.",
    en: "No tag has this name; it is made when approved.",
  },
} as const satisfies Record<string, Words>

export type WarningCode = keyof typeof WARNINGS

export const warning = (code: WarningCode, locale: AssistantLocale, count?: number) => ({
  code,
  text: WARNINGS[code][locale].replace("{n}", String(count ?? 0)),
  ...(count === undefined ? {} : { count }),
})

/** Plain sentences with numbers put in; the template is ours, never the model's. */
export function sentence(
  template: Words,
  locale: AssistantLocale,
  values: Record<string, string | number>
) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, String(value)),
    template[locale]
  )
}

/**
 * The second question a wide or large change asks before it runs (D7):
 * the server's own words around the server's summary, never the model's.
 */
export const SECOND_CONFIRM: Words = {
  tr: "Bu geniş kapsamlı bir değişiklik: {summary} Onaylıyor musunuz?",
  en: "This is a wide change: {summary} Do you confirm?",
}

export const STATUS_WORDS: Readonly<Record<"published" | "draft", Words>> = {
  published: { tr: "Yayında", en: "Published" },
  draft: { tr: "Taslak", en: "Draft" },
}

/** A number as the card says it: Turkish groups and comma. */
export const numberText = (value: number, locale: AssistantLocale, digits = 2): string =>
  value.toLocaleString(locale === "tr" ? "tr-TR" : "en-GB", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  })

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
  "seo.fill_missing": { tr: "Boş SEO metinlerini doldurma", en: "Fill empty SEO texts" },
  "campaigns.create_draft": { tr: "Kampanya iletisi (taslak)", en: "Campaign message (draft)" },
  "menus.edit": { tr: "Menü düzenleme", en: "Menu edit" },
  "content.update_draft": { tr: "Taslak metni düzenleme", en: "Draft text edit" },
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
  record: { tr: "Kayıt", en: "Record" },
  fields: { tr: "Boş alanlar", en: "Empty fields" },
  link: { tr: "Bağlantı", en: "Link" },
  target: { tr: "Hedef", en: "Target" },
  text: { tr: "Yazılan metin", en: "Written text" },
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
  record_kind: { tr: "Kayıt türü", en: "Record kind" },
  records: { tr: "Kayıt sayısı", en: "Records" },
  credits: { tr: "Kredi (en çok)", en: "Credits (at most)" },
  channel: { tr: "Kanal", en: "Channel" },
  name: { tr: "Ad", en: "Name" },
  subject: { tr: "Konu", en: "Subject" },
  preheader: { tr: "Önizleme metni", en: "Preview line" },
  audience: { tr: "Kitle", en: "Audience" },
  menu: { tr: "Menü", en: "Menu" },
  page: { tr: "Sayfa", en: "Page" },
  address: { tr: "Adres", en: "Address" },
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
  ai_credits: {
    tr: "Metinler onaydan sonra yapay zekâyla yazılır; her metin kendi kredisini harcar (en çok {n}). Kredi ya da günlük sınır biterse kalanlar atlanır.",
    en: "The texts are written by AI after approval, each spending its own credit ({n} at most). If the credits or the day's limit run out, the rest are skipped.",
  },
  empty_only: {
    tr: "Yalnız boş alanlar doldurulur; dolu bir alanın üstüne yazılmaz.",
    en: "Only empty fields are filled; a filled one is never written over.",
  },
  quota_short: {
    tr: "Bugünkü yapay zekâ sınırında {n} metinlik yer kaldı; kalanlar atlanacak.",
    en: "Today's AI limit leaves room for {n} texts; the rest will be skipped.",
  },
  more_left: {
    tr: "{n} kaydın da boş alanı var; bir işlem en çok 50 kaydı doldurur, kalanlar için yeniden isteyin.",
    en: "{n} more records have empty fields; one action fills 50 at most, ask again for the rest.",
  },
  never_sent: {
    tr: "Yalnız taslak oluşturulur; gönderilmez, zamanlanmaz. Göndermek için Toplu mesajlar ekranından açın.",
    en: "Only a draft is created; it is neither sent nor scheduled. Open it on the bulk messages screen to send.",
  },
  no_audience: {
    tr: "Kitle seçilmedi; göndermeden önce taslakta kitleyi seçin.",
    en: "No audience is chosen; pick one in the draft before sending.",
  },
  external_link: {
    tr: "Mağaza dışındaki bir adrese bağlantı eklenir; tablodaki adresi tam olarak kontrol edin.",
    en: "A link to an address off the shop is added; check the full address in the table.",
  },
  live_now: {
    tr: "Menü değişikliği onaylanınca vitrinde hemen görünür.",
    en: "The menu change shows on the storefront as soon as it is approved.",
  },
  address_kept: {
    tr: "Sayfanın adresi değişmez.",
    en: "The page's address stays as it is.",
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

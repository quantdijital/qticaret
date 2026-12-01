# Pazaryeri ortak standardı (Trendyol, Hepsiburada, N11, Amazon, Etsy)

> Durum: **öneri** (2026-12-01, Oğuzhan). Kod yok. Trendyol P3'ten önce bütün pazaryerleri için tek gereksinim listesi ve tek sözleşme.
> İlgili: docs/entegrasyonlar/pazaryeri.md (Trendyol planı, §13 kararlar), adr/0092, docs/24 (çok dil/para birimi, F19).
> Kaynaklar 2026-12-01'de okundu: Trendyol developers.trendyol.com; N11 developer.n11.com; Amazon developer-docs.amazon.com/sp-api; Etsy developers.etsy.com. **Hepsiburada'nın resmi belgesi oturumsuz açılmadı (403)**; HB bilgileri ikincil kaynaktan (zanaat-dev/lonca OpenAPI dosyaları, satıcı blogları). **(D)** = doğrulanmadı; ilgili PR resmi belgeyle doğrular.

## 0. Kapsam (önerilen)

| Pazaryeri | Öneri | Gerekçe |
|---|---|---|
| Trendyol, Hepsiburada, N11 | **Al** (bu sırayla) | TR satışının çoğu; üçü de anahtar/Basic kimlik + toplu iş + takip no modeli; ortak çekirdek en çok burada kazandırır. |
| Amazon (TR + AB, SP-API) | **Al** | Tek API ile TR ve AB (aynı `sellingpartnerapi-eu` ucu, TR `A33AVAJ2PDY3EV`); yurt dışı satışın (F19) ana kapısı. Geliştirici kaydı haftalar sürer, erken başlar. |
| Etsy | **Al** (zanaat/niş ürün için) | Bıçak, deri, takı gibi ürünlerin yurt dışı kanalı; API sade, ama deneme ortamı yok ve takip no gönderimi kısıtlı (§1). |
| Pazarama | **Sonra** (talep gelirse) | API var (anahtar + secret, ürün/stok/sipariş/kargo/iade), Trendyol'a benzer; pazar payı küçük. Standart oturunca ~3–4 gün. |
| Çiçeksepeti | **Sonra** (talep gelirse) | API var (API key, satıcı onayı 3–5 gün, deneme ortamı yok); hediye/kişiye özel ürünlerde güçlü; o nişte müşteri gelirse ilk aday. |
| PttAVM | **Dışarıda** | API adresleri ve kimliği kaynaklar arasında çelişkili, anahtar destekle alınıyor, deneme ortamı yok, trafik düşük. **(D)** |
| eBay | **Dışarıda** | GittiGidiyor 2022'de kapandı; yalnız sınır ötesi (eBay.com/.de) kalıyor; yurt dışı için Amazon AB + Etsy yeterli. |

## 1. Ortak yetenek matrisi

✅ var · ⚠️ var ama kısıtlı/farklı · ❌ yok · ? bilinmiyor. Hepsiburada sütununun tamamı **(D)**.

| Yetenek | Trendyol | Hepsiburada (D) | N11 | Amazon (SP-API) | Etsy (v3) |
|---|---|---|---|---|---|
| Kimlik | ✅ Basic (key+secret) + sellerId; `User-Agent` zorunlu | ✅ Basic (panel kullanıcı/şifre), merchantId yolda; `User-Agent` entegratör adı (biçim belirsiz) | ✅ `appKey`/`appSecret` başlıkları; REST + **SOAP** (iade, fatura, soru, katalog arama hâlâ SOAP) | ⚠️ LWA OAuth (refresh → 1 sa access); SigV4 2023'te kalktı | ⚠️ OAuth2 PKCE; access 1 sa, refresh **90 gün**; `x-api-key: key:secret` |
| Entegratör kaydı | ⚠️ SelfIntegration; resmi kayıt ayrı | ⚠️ satıcı panelde entegratör tanımlar; 3. taraf onayı belirsiz | ✅ onay süreci yok; `payload.integrator` alanı | ⚠️ public developer: profil + güvenlik anketi + inceleme; PII rolü (Direct-to-Consumer Shipping) için ek güvenlik değerlendirmesi | ⚠️ Seller App yalnız kendi mağazası; çok mağaza = Personal → Commercial Access incelemesi |
| Deneme ortamı | ⚠️ stage, sabit IP izni | ✅ her alanın `-sit` ikizi | ❌ belgede yok (D) | ⚠️ statik sandbox (Listings, Orders, Feeds…); 5 istek/sn | ❌ yok (D) |
| Ürün modeli | kendi ilanı → onay | yeni ürün → moderasyon (2–24 sa) ya da HB kataloğuna eşleme | kendi içerik ya da `catalogId`/barkodla eşleme; çakışma → "Satıcı onayı bekliyor" | EAN ile ASIN eşleme (offer-only) ya da yeni ürün | taslak → görsel → aktif |
| Kategori/özellik | ✅ ağaç + özellik + değer | ✅ ağaç + özellik | ✅ ağaç + özellik | ⚠️ ağaç yok: Product Type Definitions (JSON Schema, pazaryeri başına; değişince bildirim) | ✅ taxonomy + properties |
| Marka | ✅ ada göre arama | ? | ⚠️ ayrı alan yok, özellik `1` serbest değer | ⚠️ şemada `brand` alanı | ❌ |
| Varyant | ✅ `productMainId` + varianter | ? | ✅ `productMainId` + varyant/slicer | ✅ parent/child, `variation_theme` | ⚠️ `offerings`, en çok 2–3 eksen |
| İlan gönderimi | toplu ≤1000 + `batchRequestId` | içe aktarma + `trackingId` | görev ≤1000 + task id | `putListingsItem` (tekil) ya da `JSON_LISTINGS_FEED` (≤25k, async) | tekil çağrılar |
| İlan sorunları | batch kalemi metni | moderasyon nedeni | görev `reasons` | `issues[]` + `LISTINGS_ITEM_ISSUES_CHANGE` bildirimi | yalnız istek hatası |
| Stok/fiyat | toplu ≤1000; aynı gövde 15 dk içinde hata | yükleme id + `PROCESSING` sorgusu | görev ≤1000; liste ≥ satış | `patchListingsItem` (`purchasable_offer`, `fulfillment_availability`) ya da feed | `PUT …/inventory` (tüm envanter yazılır) |
| Sipariş çekme | ✅ ≤2 hafta aralık + stream | ✅ | ✅ çağrı başına tek durum, ≤15 gün, ≤100/sayfa | ✅ **Orders v2026-01-01** `searchOrders` (v0 2027-03-27'de kalkıyor); PII rolle | ✅ receipts |
| Sipariş webhook | ⚠️ yalnız paket, imzasız (`x-api-key`) | ✅ 12 olay (8 sipariş, 4 talep), imza ? | ❌ yalnız poll | ✅ Notifications → SQS/EventBridge | ✅ HMAC-SHA256, ≤300 sn, 8 deneme/20 sa |
| Pazaryeri kargo etiketi | ✅ anlaşmalı etiket | ✅ HepsiJET/Aras ortak etiket PDF | ✅ kampanya kodu; hacimli için toplama talebi | ⚠️ Merchant Fulfillment; TR'de ? | ❌ (TR'den yok) |
| Kendi taşıyıcı + takip no | ✅ | ✅ InTransit/Delivered bildirimi | ⚠️ REST'te belgelenmemiş (D) | ✅ `confirmShipment` (v0, kalkmıyor) ya da `POST_ORDER_FULFILLMENT_DATA` | ⚠️ `createReceiptShipment` **yalnız onaylı fulfillment partner**; yoksa takip nosuz "kargolandı" |
| Fatura | ✅ link + numara | ✅ paket başına link | ⚠️ link (SOAP), PDF/PNG/JPEG | ⚠️ AB: `UPLOAD_VAT_INVOICE` (yalnız AB VAT programı); TR ? | ❌ |
| İptal / tedarik edilemedi | ✅ UnSupplied | ✅ | ✅ adet bazlı iptal | ✅ `POST_ORDER_ACKNOWLEDGEMENT_DATA` | ❌ API'de yok (D) |
| İade / talep | ✅ onay/ret (ret dosyalı) | ✅ kabul/ret (ret gerekçe + beyan) | ⚠️ SOAP: onay/beklet/ret | ⚠️ yalnız rapor; karar Seller Central'da | ❌ (D) |
| Soru-cevap / mesaj | ✅ | ✅ | ⚠️ SOAP, liste 1/dk | ⚠️ yalnız şablonlu mesaj, gelen kutusu yok | ❌ |
| Hakediş | ✅ | ✅ `mpfinance` | ❌ (D) | ✅ Finances v2024-06-19 | ✅ ledger |
| Oran sınırı | grup + satıcı katmanı (dk) | ~100–300/dk/uç | sipariş 1000/dk | uç başına token bucket, bazıları satıcıya göre dinamik | QPS + 24 sa kota, kalan başlıkta |
| Para birimi / dil | TRY / tr | TRY / tr | TRY (USD/EUR TCMB kuruyla) / tr | pazaryeri başına para birimi (`purchasable_offer.currency`) ve dil | mağaza para birimi; çeviri ucu (başlık, açıklama, etiket) |

**Öne çıkan riskler:** Etsy'de takip no gönderimi kısıtlı (fulfillment partner başvurusu gerekir). Amazon'da yalnız Orders v2026-01-01 yazılır, v0 yazılmaz. Amazon'un 2025'te duyurduğu yıllık SP-API ücreti 2026-05'te geri çekildi denir (ikincil kaynak, (D)). N11'in iade, fatura ve soru uçları için SOAP istemcisi gerekir.

## 2. Adaptör sözleşmesi (`lib/marketplaces/adapter.ts`)

İlke: **adaptör saf istemcidir** (durum tutmaz, veritabanına yazmaz); durum, kuyruk ve yeniden deneme ortak workflow'lardadır. Her pazaryeri `lib/marketplaces/<kanal>/` altında bu arayüzü uygular. Yetenek bildirimi panelin neyi göstereceğini ve işin hangi yolu izleyeceğini belirler; kanal adıyla `if` yazılmaz.

```ts
type ChannelKey = "trendyol" | "hepsiburada" | "n11" | "amazon" | "etsy"
type RemoteId = string                                 // her yerde metin; sayısal kimlik de metin saklanır

interface Capabilities {
  listing: "own" | "catalog_match" | "both"           // ilan mı, katalog eşleme mi
  listingApproval: boolean                             // onay/moderasyon bekler mi
  listingMode: "batch" | "single"                      // toplu takip no mu, tekil eşzamanlı mı
  categoryTree: boolean                                // Amazon: false (product type)
  brands: "lookup" | "free_text" | "none"
  maxVariantAxes: number | null                        // Etsy 2
  auth: "static_key" | "oauth"                         // oauth: bağlama akışı + token yenileme (Amazon, Etsy)
  transports: ("rest" | "soap")[]                      // N11: ikisi
  orderWebhook: "hmac" | "shared_key" | "queue" | "none"   // Etsy | Trendyol | Amazon SQS | N11
  marketplaceLabel: boolean
  ownCarrier: "with_tracking" | "status_only" | "none"   // Etsy (partner değilse): status_only
  invoice: "link" | "file" | "none"
  claims: "approve_reject" | "read_only" | "none"
  questions: boolean
  currencies: string[]; languages: string[]            // içerik dili
  sandbox: boolean
}

interface MarketplaceAdapter {
  key: ChannelKey
  capabilities(market: MarketRef): Capabilities        // market: Amazon/Etsy'de pazaryeri (TR, DE…)
  checkAccount(creds: Credentials): Promise<AccountCheck>   // sağlık + kimlik doğrulama

  // Katalog
  listCategories(market): Promise<RemoteCategory[]>          // düz satır: id, parent, name, path, leaf
  categoryAttributes(market, categoryId): Promise<RemoteAttribute[]>
  searchBrands?(market, query): Promise<RemoteValue[]>

  // İlan
  matchExisting(market, keys: { barcode?: string; sku: string }[]): Promise<ExistingListing[]>
  pushListings(market, items: ListingPayload[]): Promise<SubmitResult>   // batch: { batchId } | single: { results }
  pollListings(market, ref: SubmitRef): Promise<ListingOutcome[]>       // her kalem: status + MarketplaceIssue[]
  pushStockPrice(market, items: StockPrice[]): Promise<SubmitResult>
  pause(market, skus: string[]): Promise<SubmitResult>                   // stok 0 ya da satışa kapat

  // Sipariş
  fetchOrders(market, window: { since: Date; cursor?: string }): Promise<Page<RemoteOrder>>
  getOrder(market, remoteId: RemoteId): Promise<RemoteOrder>             // webhook gövdesi yalnız ipucu
  parseWebhook?(req: RawRequest): WebhookHint | null                    // imza/anahtar doğrulama dahil

  // Yerine getirme
  updatePackage(market, pkg, status: "picking" | "invoiced" | "shipped", data): Promise<void>
  marketplaceLabel?(market, pkg): Promise<LabelResult>
  sendInvoice?(market, pkg, invoice: { number: string; url?: string; pdf?: Buffer }): Promise<void>
  cancelLines(market, pkg, lines, reason: CancelReason): Promise<void>  // tedarik edilemedi

  // İade, soru
  fetchClaims?(market, since): Promise<Page<RemoteClaim>>
  decideClaim?(market, claimId, decision: ClaimDecision): Promise<void>
  fetchQuestions?(market, since): Promise<Page<RemoteQuestion>>
  answerQuestion?(market, id, text): Promise<void>

  rateLimits: RateGroup[]                               // ortak token bucket'a girdi
}
```

**Hata modeli.** Her başarısızlık `MarketplaceIssue` olur; P1'deki `TrendyolFailure` buna genelleşir:

```ts
type IssueCode =
  | "auth" | "forbidden" | "not_found" | "rate_limited" | "unavailable" | "invalid_response"   // çağrı düzeyi (P1)
  | "rejected" | "needs_document" | "missing_attribute" | "invalid_value" | "brand_unknown"
  | "category_closed" | "duplicate" | "price_out_of_range" | "image_invalid" | "unknown"      // kalem düzeyi
interface MarketplaceIssue {
  code: IssueCode            // işler buna göre karar verir
  transient: boolean         // true → kuyrukta kalır, yeniden denenir
  remoteCode?: string        // pazaryerinin kendi kodu (Amazon `issues[].code`, Trendyol `key`)
  text: string               // pazaryerinin cümlesi, aynen (providerText'ten geçmiş; kişisel veri ayıklanmış)
  field?: string             // ilgili özellik/alan, "düzelt" bağlantısı için
  severity: "error" | "warning"
}
```

Pazaryerinin metni **çevrilmez, kısaltılmaz**; panelde ayrı satırda "Trendyol'un açıklaması" olarak gösterilir. Bizim Türkçe özetimiz `code`'dan i18n anahtarıyla gelir.

**Oran sınırı.** Adaptör grupları (`{ group, perMinute, burst }`) bildirir; ortak `lib/marketplaces/rate-limit.ts` (P1'deki Trendyol token bucket'ın genellemesi) kanal+mağaza+grup başına uygular. Amazon ve Etsy sınırı yanıt başlığında bildirirse (`x-amzn-RateLimit-Limit`, `x-remaining-this-second`/`x-remaining-today`) bucket ona göre daralır; Amazon bu başlığı her zaman göndermez ve bazı sınırlar satıcıya göre dinamiktir, sabit zamanlayıcıya güvenilmez. 429 ve `Retry-After` ortak `lib/clients/retry.ts`'tedir. 30 dakikadan uzun süren sınır "uzun oran sınırı" bildirimi doğurur (§3).

**Kimlik.** Sırlar her kanalda `integration-credentials`'ta zarfla (adr/0027); `auth: "oauth"` kanallarda (Amazon, Etsy) panelde "Bağla" düğmesi pazaryerinin izin sayfasına gider, dönüşte refresh token mühürlenir; access token yalnız bellekte/Redis'te kısa ömürlü tutulur. Etsy refresh token'ı 90 günde düşer (kullanıldıkça yenilenir); yenileme başarısızsa ya da 401 gelirse kanal duraklar ve "yeniden bağla" bildirimi çıkar. Webhook doğrulaması kanal tipine göre ortak katmandadır (HMAC + 300 sn zaman penceresi, paylaşılan anahtar sabit zamanlı karşılaştırma, SQS kuyruğu); her durumda gövde **yalnız ipucudur**, kayıt API'den yeniden okunur (adr/0092 §4).

**Tekillik (idempotency).** Her yazma çağrısı bir anahtar taşır: `sha256(channel, market, kind, sku, content_hash | stock_price_hash)`. Aynı anahtar başarıyla gönderilmişse yeniden gönderilmez (Trendyol'un 15 dk tekrar hatası, Amazon feed tekrarları). Sipariş içe almada tekillik `(channel, market, remote_package_id)` unique indeksidir.

**Para birimi ve dil (F19, docs/24).** Pazaryerine giden fiyat **o pazaryerinin para biriminde** sunucuda hesaplanır: önce varyantın o para biriminde tanımlı fiyatı (docs/24 çok para birimi), yoksa TRY × `exchange-rates` kuru, sonra kanal kuralı ve pazaryeri yuvarlaması. Kur kaynaklı fiyat panelde "kurdan" rozetiyle görünür. İçerik dili `capabilities.languages`'tan seçilir: Medusa çeviri modülünde o dilde çeviri yoksa ilan **gönderilmez**, "çeviri eksik" sorunu düşer (otomatik makine çevirisi ayrı, açık ayar). İçe alınan siparişin tutarı pazaryerinin para biriminde olduğu gibi yazılır (adr/0092 §2); e-fatura TL dışını reddettiği için yurt dışı siparişlerde fatura yolu "dışarıda" olur (docs/24 kararına bağlı).

## 3. Ortak kullanıcı standardı (her kanalda aynı; atlanmaz)

**Tek ekran kalıbı.** Ayarlar > Satış kanalları > *Kanal*: aynı beş sekme, kanal yeteneğine göre gizlenen parçalar: **Bağlantı** · **Eşleme** (kategori/özellik/marka) · **Ürünler** · **Sorunlar** · **Kurallar**. Siparişler ve iadeler ayrı ekran açmaz; mevcut ekranlarda kanal rozeti ve filtresiyle görünür. Bileşenler `apps/panel/src/features/marketplaces/` altında kanal adı almayan ortak bileşenlerdir; kanal yalnız bağlantı formunu (alanları) ve yetenek bildirimini getirir.

**Her başarısızlık için aynı dört şey:**
1. **Zil bildirimi** (adr/0020 `feed`), **gruplu**: aynı kanal + tür + 1 saat içindeki olaylar tek bildirimde birleşir: "Trendyol 3 ürünü reddetti", "Hepsiburada'ya stok gönderilemedi (12 ürün)". Yeni grup `ALERT_GROUPS.marketplaces: ["marketplaces."]`.
2. **İsteğe bağlı e-posta**: Ayarlar > Bildirimler'de "Pazaryeri sorunları" anahtarı (`alertStaff`, varsayılan açık), günlük özet ya da anında (varsayılan anında, gruplu).
3. **Sorun listesi**: kanal sayfasının Sorunlar sekmesi; satır başına ürün/sipariş, bizim özetimiz, pazaryerinin metni **aynen**, ilk/son görülme, deneme sayısı, "düzelt" bağlantısı (ürüne, eşlemeye ya da bağlantıya).
4. **Tek tıkla yeniden dene**: satır başına ve toplu; `transient` olmayanlar da elle yeniden denenebilir (düzeltildikten sonra).

| Olay | Bildirim türü (`trigger_type`) | Ne zaman |
|---|---|---|
| İlan reddedildi / moderasyon reddi | `marketplaces.listing_rejected` | Kalem sonucu geldiğinde |
| Ek belge isteniyor | `marketplaces.listing_needs_document` | Sorun kodu `needs_document` |
| Stok/fiyat gönderilemedi | `marketplaces.stock_price_failed` | Kalıcı hata ya da 3 deneme sonra |
| Sipariş alınamadı (eşleşmeyen barkod dahil) | `marketplaces.order_import_failed` | Hemen (para ve süre kritik) |
| Kargo/fatura bildirilemedi | `marketplaces.fulfillment_push_failed` | 3 deneme sonra; kargo süresi yaklaşıyorsa hemen |
| Kimlik geçersiz / süresi doldu | `marketplaces.credentials_invalid` | İlk 401'de; kanal otomatik **duraklar** |
| Uzun oran sınırı | `marketplaces.rate_limited_long` | 30 dk'dan uzun sürerse |
| Eşitleme durdu (iş çalışmıyor) | `marketplaces.sync_stalled` | Son başarılı eşitleme > 3 × aralık |

**Durum rozetleri** (ürün listesinde kanal sütunu, ürün detayında kanal kartı; her ürün × kanal için tek kelime): `taslak` · `gönderiliyor` · `onayda` · `yayında` · `reddedildi` · `belge bekliyor` · `hata` · `duraklatıldı` · `çeviri eksik`. Rozetin üstüne gelince son sorun ve pazaryeri metni görünür.

**Bilgilendirme kuralları:**
- **Elle düzenleme uyarısı:** Bağlantı ve Ürünler sekmesinde kalıcı not: "Pazaryeri panelinde yaptığınız içerik, fiyat ve stok değişiklikleri bir sonraki eşitlemede bizim kataloğumuzdaki değerle değiştirilir." İlk bağlantıda onay kutusu.
- **Onay süresi bilgisi:** `listingApproval` olan kanalda gönderimden sonra "Onay genelde X saat–Y gün sürer" (kanal bildirimindeki metin; doğrulanmamışsa genel cümle).
- **Eşitleme gecikmesi:** her sekmenin başında "Son eşitleme: stok 2 dk önce · sipariş 4 dk önce · ilan 1 sa önce" (`marketplace_sync_run`'dan); eşik aşılınca sarı, durunca kırmızı.
- **Kanalı duraklat:** tek düğme; işler durur, webhook kabul edilir ama işlenmez (kuyrukta), pazaryerindeki ilanlara dokunulmaz. Ayrı seçenek "duraklat ve stokları 0'la" (tatil modu).
- **Kanal başına fiyat kuralı ve stok tamponu:** % + sabit, yuvarlama (ör. ,90), varyant bazında ezme; tampon varsayılan 0 (§13 kararı). Önizleme: "Bu kuralla 120,00 ₺ → 138,90 ₺".
- Basit alternatif: kanal "yalnız sipariş al" modunda açılabilir (ilan ve stok gönderimi kapalı, mevcut ilanlar barkodla eşlenir).

## 4. Ortak veri modeli ve PR #635'te gereken değişiklikler

P2'nin tabloları zaten `channel` sütunu taşıyor; genelleşme için **az ama şimdi yapılması ucuz** değişiklikler gerekir (veri yok, migration aynı PR'da yeniden üretilir):

1. **Uzak kimlikler metin olsun.** `marketplace_category.remote_id`, `parent_remote_id`, `marketplace_category_map.remote_category_id`, `brand_remote_id`: `number` → `text`. Amazon product type (`"KNIFE"`), HB özellik kimlikleri **(D)** ve Etsy değer kimlikleri sayı değil ya da 32-bit'e sığmayabilir. `lib/marketplaces/mapping.ts`'te `attribute_map` anahtar regex'i (`^\d{1,10}$`) ve değer eşlemesi (`z.number()`) → kısa metin.
2. **`market` sütunu.** Amazon ve Etsy'de bir hesap birden çok pazaryerine satar (DE, FR, TR…) ve kategori şeması/para birimi pazaryerine göre değişir. `marketplace_channel`, `marketplace_category`, `marketplace_category_map`'e `market text not null default 'default'` eklenir; unique indeksler `(channel, market, …)` olur. TR kanalları `default` kullanır.
3. **Ortak tipler `trendyol/`'dan çıksın.** `mapping.ts` `CategoryAttribute`'u `trendyol/catalog.ts`'ten alıyor; `lib/marketplaces/types.ts`'e `RemoteAttribute { id, name, required, allowCustom, varianter, values }` taşınır, Trendyol dönüştürür. Kod davranışı değişmez.
4. `MARKETPLACE_CHANNELS` enum'u kalabilir (yeni kanal = enum + migration); alternatif metin + Zod. Öneri: enum kalsın, kanal eklemek zaten migration'lı PR.

Sonraki PR'larda gelecek tablolar (pazaryeri.md §4'teki taslağın genellenmiş hali; hepsinde `channel`, `market`):

| Tablo | Genelleştirme notu |
|---|---|
| `marketplace_listing` | `remote_product_main_id` → `remote_group_id`; `remote_listing_id` (Amazon SKU/ASIN, Etsy listing_id, HB SKU); `status` §3 rozetleriyle aynı küme; `issues` json (`MarketplaceIssue[]`); `submit_ref` (batch/task/feed id); `currency`, `last_sent_price`. |
| `marketplace_order` | unique `(channel, market, remote_package_id)`; `currency`; `fulfillment_mode` (`marketplace_label`/`own_carrier`). |
| `marketplace_claim` | değişmez; `capabilities.claims` `none` ise kullanılmaz. |
| `marketplace_sync_run` | `kind` + `market`; eşitleme gecikmesi göstergesi buradan okunur. |
| `marketplace_issue` (yeni) | `channel`, `market`, `subject_type` (`listing`/`order`/`account`/`job`), `subject_id`, `code`, `remote_code`, `text`, `transient`, `attempts`, `first_seen_at`, `last_seen_at`, `resolved_at`, `notified_group_key`. Sorunlar sekmesi, yeniden dene ve bildirim gruplaması tek tablodan çalışır. |

## 5. Ortak test standardı

- **Sahte sunucu her pazaryeri için** `packages/testing/src/<kanal>/` (Trendyol'unki var), `pnpm dev:<kanal>`; aynı senaryo düğmeleri: gecikmeli onay, kalem reddi (pazaryeri metniyle), `needs_document`, 401, 429 + `Retry-After`, 5xx, sayfalama, yinelenen webhook.
- **Ortak sözleşme paketi** `integration-tests/http/marketplace-contract.spec.ts` (`carrier-contract.spec.ts` kalıbı): her adaptör + sahte sunucu için aynı senaryolar koşar: hesap sınama, katalog düz satırları, ilan gönder → sonuç, stok-fiyat tekilliği, sipariş poll + webhook = tek sipariş, kargo/fatura bildirimi, iptal, hata kodlarının `IssueCode`'a eşlenmesi, oran sınırı. `capabilities`'de olmayan senaryo atlanır (atlama da raporlanır).
- **Birim:** eşleme (ürün → payload, sipariş → Medusa girdisi), fiyat kuralı + kur + yuvarlama, durum çevirisi, hata eşlemesi (pazaryeri belgesindeki örnek gövdelerle).
- **Kullanıcı standardı testi:** her `trigger_type` için bildirim gruplaması, e-posta anahtarı, yeniden dene, rozet değişimi (panel birim + bir uçtan uca).
- **Gerçek hesapla doğrulama** F16 düzeninde, kanal başına kontrol listesiyle (docs/25'e satır). Etsy'de deneme ortamı olmadığı için gerçek mağazada tek, gizli (draft) ilanla.

## 6. Yol haritası ve PR sırası

| Sıra | İş | Tahmin (iş günü) | Ortaktan gelen | Kanala özel |
|---|---|---|---|---|
| S0 | Bu standart + #635'e §4 değişiklikleri (1–3) | 1 | — | — |
| S1 | Ortak çekirdek: `adapter.ts`, `types.ts`, genel rate-limit, `MarketplaceIssue`, `marketplace_issue` tablosu, bildirim grubu, sözleşme test iskeleti; Trendyol'u arayüze oturt | 2–3 | — | Trendyol dönüşümleri |
| T-P3…P8 | Trendyol planı (pazaryeri.md §12) standart üstünde: ilan, stok-fiyat, sipariş, webhook, kargo/fatura, iade; ortak panel sekmeleri ilk kez burada | 10–13 | workflow'lar, işler, panel, bildirimler | istemci uçları, durum çevirisi |
| H | Hepsiburada: önce resmi belge tarayıcıda oturumla okunur (bu belgedeki (D)'ler kapanır), sonra HB-1 katalog+ilan, HB-2 stok-fiyat+sipariş+webhook, HB-3 kargo/fatura/talep | 6–8 | ~%70 (panel, workflow, testler, bildirimler) | alan başına ayrı host, katalog eşleme/moderasyon, ortak etiket PDF, webhook olayları |
| N | N11: REST (ürün, stok-fiyat, sipariş) + küçük SOAP istemcisi (fatura linki, iade, soru) | 5–7 | ~%70 | görev modeli, tek durumlu sipariş sorgusu, kampanya kodlu kargo, SOAP |
| A | Amazon TR + AB: LWA bağlama, product type şeması → özellik eşleme (JSON Schema'dan form), `market` çoklu, Orders v2026-01-01, Notifications (SQS), feed ile toplu ilk yükleme, çok para birimi | 12–16 | ~%50 | şema tabanlı eşleme, OAuth, PII rolü, feed raporları, AB VAT faturası |
| E | Etsy: OAuth, taxonomy+properties, offerings, receipts + HMAC webhook, çeviri ucu | 5–7 | ~%60 | takip no kısıtı (partner değilse yalnız "kargolandı"), eksen sınırı, kargo profili |

Sıra: S0 → S1 → Trendyol P3–P8 → H → N → (F19 çoklu dil/para birimi, docs/24) → A → E. Amazon geliştirici kaydı, Etsy uygulama/Commercial Access ve Etsy fulfillment partner başvuruları **şimdi** başlatılır (onaylar haftalar sürebilir). Pazarama/Çiçeksepeti talep gelirse H'den sonra ~3–4'er gün.

## 7. Sahip kararları (2026-12-01)

1. **Kapsam (şimdi):** yalnız **Trendyol** ve **N11**. Şirket henüz yok; ikisi de satıcının kendi anahtarıyla bağlanır, platform başvurusu gerekmez. Canlı deneme müşterilerin anahtarlarıyla.
2. **Sonra (şirket kurulunca):** Hepsiburada (entegratör kaydı), Amazon (public developer, şirket ve sicil no şart), Etsy Commercial Access. İdefix, Pazarama, Çiçeksepeti şimdilik yok. Araştırma `pazaryeri-listesi.md`'de durur.
3. **Yurt dışı siparişte fatura:** başlangıçta dışarıda kesilir; biz yalnız durumu göndeririz.
4. **Sorun e-postası:** mağaza seçer: anında gruplu (varsayılan) | günlük özet | kapalı. Panel zili her zaman anında; "sipariş alınamadı" e-postası kapalı değilse her zaman anında.
5. **Ortak altyapı:** tek veri modeli, tek sorun/bildirim servisi, tek panel kalıbı; pazaryerine özel yalnız adaptör (API çevirisi) ve sahte sunucusu.

# Pazaryeri ortak standardı (Trendyol, Hepsiburada, N11, Amazon, Etsy)

> Durum: **bağlayıcı plan** (2026-12-01, Oğuzhan). Trendyol + N11 için ortak çekirdeğin sözleşmesi, veri modeli ve sırası; bağımsız plan incelemesinin (30 bulgu) bulguları işlendi. #9–#11 ve #23–#25 kodda, PR #635'te kapanır.
> İlgili: docs/entegrasyonlar/pazaryeri.md (eşitleme kuralları, workflow'lar, işler, PR sırası), adr/0092 (kararlar), docs/kvkk-envanter.md, docs/24 (F19).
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
| Kimlik | ✅ Basic (key+secret) + sellerId; `User-Agent` zorunlu | ✅ Basic (panel kullanıcı/şifre), merchantId yolda; `User-Agent` entegratör adı (biçim belirsiz) | ✅ her istekte başlıkta `appKey` + `appSecret` (kategori uçlarında da 15.08.2025'ten beri ikisi); başlık adlarının tam yazımı belgede yok (⚠️ `appkey`/`appsecret` varsayıldı, istemci ayarı); REST + **SOAP** (iade, fatura, soru, katalog arama hâlâ SOAP) | ⚠️ LWA OAuth (refresh → 1 sa access); SigV4 2023'te kalktı | ⚠️ OAuth2 PKCE; access 1 sa, refresh **90 gün**; `x-api-key: key:secret` |
| Entegratör kaydı | ⚠️ SelfIntegration; resmi kayıt ayrı | ⚠️ satıcı panelde entegratör tanımlar; 3. taraf onayı belirsiz | ✅ onay süreci yok; `payload.integrator` alanı | ⚠️ public developer: profil + güvenlik anketi + inceleme; PII rolü (Direct-to-Consumer Shipping) için ek güvenlik değerlendirmesi | ⚠️ Seller App yalnız kendi mağazası; çok mağaza = Personal → Commercial Access incelemesi |
| Deneme ortamı | ⚠️ stage, sabit IP izni | ✅ her alanın `-sit` ikizi | ❌ belgede hiç geçmiyor (doğrulandı); sınama canlı hesapta salt okuma | ⚠️ statik sandbox (Listings, Orders, Feeds…); 5 istek/sn | ❌ yok (D) |
| Ürün modeli | kendi ilanı → onay | yeni ürün → moderasyon (2–24 sa) ya da HB kataloğuna eşleme | kendi içerik ya da `catalogId`/barkodla eşleme; çakışma → "Satıcı onayı bekliyor" | EAN ile ASIN eşleme (offer-only) ya da yeni ürün | taslak → görsel → aktif |
| Kategori/özellik | ✅ ağaç + özellik + değer | ✅ ağaç + özellik | ✅ `GET /cdn/categories` tek istekte tüm ağaç (`subCategories: null` = yaprak); `GET /cdn/category/{id}/attribute` özellik + değer | ⚠️ ağaç yok: Product Type Definitions (JSON Schema, pazaryeri başına; değişince bildirim) | ✅ taxonomy + properties |
| Marka | ✅ ada göre arama | ? | ⚠️ ayrı alan yok: "Marka" `attributeId=1`, zorunlu, `customValue` alır; arama ucu yok | ⚠️ şemada `brand` alanı | ❌ |
| Varyant | ✅ `productMainId` + varianter | ? | ✅ `productMainId` + varyant/slicer | ✅ parent/child, `variation_theme` | ⚠️ `offerings`, en çok 2–3 eksen |
| İlan gönderimi | toplu ≤1000 + `batchRequestId` | içe aktarma + `trackingId` | görev ≤1000 + task id | `putListingsItem` (tekil) ya da `JSON_LISTINGS_FEED` (≤25k, async) | tekil çağrılar |
| İlan sorunları | batch kalemi metni | moderasyon nedeni | görev `reasons` | `issues[]` + `LISTINGS_ITEM_ISSUES_CHANGE` bildirimi | yalnız istek hatası |
| Stok/fiyat | toplu ≤1000; aynı gövde 15 dk içinde hata | yükleme id + `PROCESSING` sorgusu | görev ≤1000; liste ≥ satış | `patchListingsItem` (`purchasable_offer`, `fulfillment_availability`) ya da feed | `PUT …/inventory` (tüm envanter yazılır) |
| Sipariş çekme | ✅ ≤2 hafta aralık + stream | ✅ | ✅ `GET /rest/delivery/v1/shipmentPackages`: tarih epoch ms (GMT+3) ≤15 gün, sayfa 0'dan ≤100, durum filtresi çağrı başına tek (verilmezse hepsi), `orderByField` ile son değişime göre sıra; Kasım 2024 öncesi gelmez. Pencerenin son değişime göre süzüp süzmediği (D, F16) | ✅ **Orders v2026-01-01** `searchOrders` (v0 2027-03-27'de kalkıyor); PII rolle | ✅ receipts |
| Sipariş webhook | ⚠️ yalnız paket, imzasız (`x-api-key`) | ✅ 12 olay (8 sipariş, 4 talep), imza ? | ❌ belgede yok (doğrulandı); yalnız poll | ✅ Notifications → SQS/EventBridge | ✅ HMAC-SHA256, ≤300 sn, 8 deneme/20 sa |
| Pazaryeri kargo etiketi | ✅ anlaşmalı etiket | ✅ HepsiJET/Aras ortak etiket PDF | ⚠️ anlaşmalı kargo: siparişte kampanya kodu, takip no ve linki n11'den gelir; hacimli için toplama talebi (REST). Etiket (ZPL/PDF) ucu yok | ⚠️ Merchant Fulfillment; TR'de ? | ❌ (TR'den yok) |
| Kendi taşıyıcı + takip no | ✅ | ✅ InTransit/Delivered bildirimi | ❌ REST'te uç yok (doğrulandı); SOAP `MakeOrderItemShipment` WSDL'de duruyor, belgesiz, çalıştığı doğrulanmadı (D) | ✅ `confirmShipment` (v0, kalkmıyor) ya da `POST_ORDER_FULFILLMENT_DATA` | ⚠️ `createReceiptShipment` **yalnız onaylı fulfillment partner**; yoksa takip nosuz "kargolandı" |
| Fatura | ✅ link + numara | ✅ paket başına link | ⚠️ yalnız SOAP `SaveLinkSellerInvoice`: https link (PDF/PNG/JPEG), sipariş başına tek, dosya yükleme yok | ⚠️ AB: `UPLOAD_VAT_INVOICE` (yalnız AB VAT programı); TR ? | ❌ |
| İptal / tedarik edilemedi | ✅ UnSupplied | ✅ | ✅ adet bazlı iptal | ✅ `POST_ORDER_ACKNOWLEDGEMENT_DATA` | ❌ API'de yok (D) |
| İade / talep | ✅ onay/ret (ret dosyalı) | ✅ kabul/ret (ret gerekçe + beyan) | ⚠️ SOAP: onay/beklet/ret | ⚠️ yalnız rapor; karar Seller Central'da | ❌ (D) |
| Soru-cevap / mesaj | ✅ | ✅ | ⚠️ SOAP, liste 1/dk | ⚠️ yalnız şablonlu mesaj, gelen kutusu yok | ❌ |
| Hakediş | ✅ | ✅ `mpfinance` | ⚠️ satır bazında komisyon alanları siparişte (REST); hakediş listesi yalnız SOAP `SettlementService` WSDL'de, belgesiz (D) | ✅ Finances v2024-06-19 | ✅ ledger |
| Oran sınırı | grup + satıcı katmanı (dk) | ~100–300/dk/uç | sipariş listesi 1000/dk, soru listesi 1/dk; öteki uçlarda yazılmamış; 401/403/429 belgelenmemiş | uç başına token bucket, bazıları satıcıya göre dinamik | QPS + 24 sa kota, kalan başlıkta |
| Para birimi / dil | TRY / tr | TRY / tr | TRY (USD/EUR TCMB kuruyla) / tr | pazaryeri başına para birimi (`purchasable_offer.currency`) ve dil | mağaza para birimi; çeviri ucu (başlık, açıklama, etiket) |

**Öne çıkan riskler:** Etsy'de takip no gönderimi kısıtlı (fulfillment partner başvurusu gerekir). Amazon'da yalnız Orders v2026-01-01 yazılır, v0 yazılmaz. Amazon'un 2025'te duyurduğu yıllık SP-API ücreti 2026-05'te geri çekildi denir (ikincil kaynak, (D)). N11'in iade, fatura ve soru uçları için SOAP istemcisi gerekir.

**N11 sütununun kaynağı ve kargo sonucu (S1 ön incelemesi, 2026-12-01).** N11 sütunu resmî belgeyle doğrulandı: https://developer.n11.com/documentation (kimlik ve uç sayfaları, sipariş listeleme servisi, kategori ağacı ve özellikleri, changelog). Eski `www.n11.com/api-dokumantasyon` artık açılmıyor. SOAP ürün servisleri 25.01.2025'te kapandı; sipariş servisleri 25.12.2024'te REST'e taşındı; kalan SOAP servisleri (fatura linki, iade, soru-cevap, katalog arama) için duyurulmuş kapanış tarihi yok. **Kargo sonucu:** N11 MVP'si **yalnız anlaşmalı kargo** ile çalışır (kampanya kodu, takip no ve link n11'den gelir; hacimli için toplama talebi). Mağazanın kendi taşıyıcısıyla takip no göndermek REST'te yok; yalnız SOAP `MakeOrderItemShipment` gerçek hesapta doğrulanırsa eklenir (F16). Etiket (ZPL/PDF) ucu yoktur. Adaptör bunu yetenekte bildirir: `ownCarrier: "none"`, `marketplaceLabel: false`, `invoice`/`claims: "none"`, `questions: false`, `orderWebhook: "none"`, `sandbox: false` (`lib/marketplaces/n11/adapter.ts`).

## 2. Adaptör sözleşmesi (`lib/marketplaces/adapter.ts`)

İlke: **adaptör saf istemcidir** (durum tutmaz, veritabanına yazmaz); durum, kuyruk, kilit ve yeniden deneme ortak workflow'lardadır. Her pazaryeri `lib/marketplaces/<kanal>/` altında bu arayüzü uygular. Yetenek bildirimi panelin neyi göstereceğini ve işin hangi yolu izleyeceğini belirler; kanal adıyla `if` yazılmaz. Arayüz S1'de **iki adaptörle** (Trendyol tam, N11 salt-okuma yarısı) dondurulur; tek adaptörden çıkan arayüz ikinci kanalda kırılır (inceleme #22).

```ts
type ChannelKey = "trendyol" | "n11" | "hepsiburada" | "amazon" | "etsy"
type RemoteId = string                                 // her yerde metin; sayısal kimlik de metin saklanır

interface Capabilities {
  listing: "own" | "catalog_match" | "both"
  listingApproval: boolean                             // onay/moderasyon bekler mi
  listingMode: "batch" | "single"
  listingKey: "barcode" | "stock_code"                 // ilanın uzak anahtarı: Trendyol barkod, N11 stockCode
  categoryTree: boolean                                // Amazon: false (product type)
  brands: "lookup" | "free_text" | "none"              // N11: free_text (özellik değeri)
  maxVariantAxes: number | null
  maxStock: number | null                              // Trendyol 20.000: üstü kırpılır, hata sayılmaz
  auth: "static_key" | "oauth"
  orderWebhook: "hmac" | "shared_key" | "queue" | "none"
  orderQueryByUpdate: boolean                          // "son değişime göre" sorgu API'de var mı (yoksa adaptör taklit eder)
  marketplaceLabel: boolean
  ownCarrier: "with_tracking" | "status_only" | "none"
  invoice: "link" | "file" | "none"
  claims: "approve_reject" | "read_only" | "none"
  questions: boolean
  currencies: string[]; languages: string[]
  sandbox: boolean
}
// SOAP/REST ayrımı yetenek değildir: adaptörün içidir (N11 SOAP'ı `lib/clients/xml.ts` + `soap-fault.ts` ile).

// Fabrika: kimlik bilgisi yöntemlere geçmez, adaptör örneğine bağlanır.
function createAdapter(account: ResolvedAccount): MarketplaceAdapter   // account = kanal satırı + açılmış sırlar

interface MarketplaceAdapter {
  key: ChannelKey
  capabilities(market: MarketRef): Capabilities
  checkAccount(): Promise<AccountCheck>                 // sağlık + kimlik + webhook durumu (varsa)

  // Katalog
  listCategories(market): Promise<RemoteCategory[]>     // düz satır: id, parent, name, path, leaf
  categoryAttributes(market, categoryId): Promise<RemoteAttribute[]>
  searchBrands?(market, query): Promise<RemoteValue[]>

  // İlan
  pushListings(market, items: ListingPayload[]): Promise<SubmitResult>   // her kalem `op: "create" | "update"`
  pollListings(market, ref: SubmitRef): Promise<ListingOutcome[]>        // yalnız gönderim sonucu
  readListings(market, q: { keys?: ListingKey[]; status?: RemoteListingStatus; cursor?: string })
    : Promise<Page<RemoteListingState>>     // onay/ret + sorunlar, satışta mı, stok, fiyat; "mevcut ilanı eşle" bunun `keys` hali
  pushStockPrice(market, items: StockPrice[]): Promise<SubmitResult>    // stok 0 = satıştan düşür; ayrı `pause` yok

  // Sipariş
  fetchOrders(market, w: { since: Date; until: Date; cursor?: string })
    : Promise<{ items: RemoteOrder[]; cursor?: string; truncated: boolean }>   // pencerede DEĞİŞEN siparişler
  getOrder(market, remoteOrderNo: RemoteId): Promise<RemoteOrder>       // webhook gövdesi yalnız ipucu
  parseWebhook?(req: RawRequest): WebhookHint | null
  readWebhook?(): Promise<WebhookState>; registerWebhook?(url, key): Promise<RemoteId>

  // Yerine getirme (Trendyol'un `updatePackage(status)` biçimi yerine niyet yöntemleri)
  acknowledge(market, pkg): Promise<void>                                // Picking / onaylandı
  markInvoiced(market, pkg, invoiceNumber: string): Promise<void>
  sendInvoice?(market, pkg, invoice: { number: string; url?: string; pdf?: Buffer }): Promise<void>
  setTracking(market, pkg, carrier: CarrierKey, trackingNo: string): Promise<void>   // CarrierKey → uzak kod tablosu adaptörde
  marketplaceLabel?(market, pkg): Promise<LabelResult>
  cancelLines(market, pkg, lines: { remoteLineId: RemoteId; qty: number }[], reason: CancelReason): Promise<void>

  // İade, soru
  fetchClaims?(market, since): Promise<Page<RemoteClaim>>
  decideClaim?(market, claimId, decision: ClaimDecision): Promise<void>
  fetchQuestions?(market, since): Promise<Page<RemoteQuestion>>
  answerQuestion?(market, id, text): Promise<void>

  rateLimits: RateGroup[]
}
```

**Sipariş çekme garantisi.** `fetchOrders` pencere içinde *durumu değişen* her siparişi döndürmek zorundadır; yalnız "oluşturulma tarihine göre" sorgulanan bir API'de eski siparişin iptali kaçar. API bunu vermiyorsa (`orderQueryByUpdate: false`, N11'de çağrı başına tek durum) adaptör durumları sırayla tarar ve iptal/iade durumlarını ayrıca ister. `truncated: true` (Trendyol 10.000 kayıt sınırı) gelince iş pencereyi böler. Trendyol'un son değişim alanıyla sıralaması **doğrulanacak (T-P5)**; N11'in durum listesi belgede: `Created`, `Picking`, `Shipped`, `Cancelled`, `Delivered`, `Unpacked`, `UnSupplied` (developer.n11.com, sipariş listeleme servisi); tarih penceresinin son değişime göre süzüp süzmediği gerçek hesapta doğrulanacak (F16), o güne dek N11 `orderQueryByUpdate: false` bildirir.

**Sipariş kalemi** hem `barcode` hem `stockCode` hem `remoteLineId` taşır; eşleme `capabilities.listingKey` alanıyla `marketplace_listing`'den yapılır (§4), canlı varyantın bugünkü barkodundan değil.

**Hata modeli.** Her başarısızlık `MarketplaceIssue` olur; P1'deki `TrendyolFailure` buna genelleşir:

```ts
type IssueCode =
  | "auth" | "forbidden" | "not_found" | "rate_limited" | "unavailable" | "invalid_response"   // çağrı düzeyi
  | "rejected" | "needs_document" | "missing_attribute" | "invalid_value" | "brand_unknown"
  | "category_closed" | "duplicate" | "price_out_of_range" | "image_invalid"                  // ilan kalemi
  | "state_conflict" | "already_sent" | "unmatched_sku" | "oversold" | "no_try_price"          // sipariş/paket/fiyat
  | "barcode_missing" | "inventory_untracked" | "key_changed" | "mapping_missing"
  | "duplicate_barcode" | "product_not_published"                                          // gönderim öncesi denetim (T-P3)
  | "unknown"
interface MarketplaceIssue {
  code: IssueCode; transient: boolean
  remoteCode?: string        // pazaryerinin kendi kodu
  text: string               // pazaryerinin cümlesi, aynen (providerText'ten geçmiş; kişisel veri ayıklanmış)
  field?: string             // "düzelt" bağlantısı için
  severity: "error" | "warning"
}
```

Pazaryerinin metni **çevrilmez, kısaltılmaz**; panelde ayrı satırda "Trendyol'un açıklaması" olarak gösterilir. Bizim Türkçe özetimiz `code`'dan i18n anahtarıyla gelir.

**Metni kim görür** (#640 güvenlik incelemesi D4): sorun e-postası zilin kuralıyla gider (`lib/notifications/access.ts`; adresi bir personele ait olmayan ya da rolü kanalın sayfasını görmeyen adrese gitmez); `readonly` rolü Sorunlar listesinde ve e-postada metni almaz, yalnız `code` ve sayıları görür. T-P5'in sipariş/paket sorunları (`subject_type` `order`/`package`) `text`'e yazılmadan önce alıcı verisinden (ad, adres, telefon, e-posta, T.C. kimlik no) arındırılır; alıcıyı tanıtan bilgi yalnız siparişin kendi ekranında okunur.

**Yeniden denemede başarı sayılanlar** (inceleme #26; T-P4/T-P7'de testle): aynı gövdenin 15 dk içinde tekrar hatası → `already_sent` (başarı); fatura linki 409 → başarı; `maxStock` üstü stok kırpılarak gönderilir (uyarı, hata değil). Paket zaten ileri durumdaysa → `state_conflict`; iş paketi API'den yeniden okur, kuyruğu düşürür.

**Oran sınırı ve devre kesici** (inceleme #14). Adaptör grupları (`{ group, perMinute, burst }`) bildirir. Kova **Redis'tedir** (`lib/marketplaces/rate-limit.ts`, anahtar kanal + hesap + grup): server ve worker ayrı süreç olunca bellek içi kova aynı sınırı iki kez harcar. Devre kesici de **grup başınadır** (`lib/clients/http-client.ts` bugün istemci başına tek kesici tutuyor; S1'de grup anahtarı eklenir): ürün yazmadaki 5xx sipariş çekmeyi kesmez. Uzun ya da toplu çağrı yalnız worker'da koşar; panel düğmesi `async-job` açar. Panelde eşzamanlı kalabilen kısa okumalar (hesap sınama, tek kategorinin özellikleri; PR #635'teki `POST …/attributes`) aynı Redis kovasından geçer. Amazon/Etsy sınır başlıkları kovayı daraltır; 429 ve `Retry-After` `lib/clients/retry.ts`'tedir. 30 dakikadan uzun sınır bildirim doğurur (§3).

**Kimlik.** Sırlar `integration-credentials`'ta zarfla (adr/0027); `createAdapter` açılmış sırrı yalnız örneğin ömrü boyunca bellekte tutar. `auth: "oauth"` kanallarda (Amazon, Etsy) "Bağla" düğmesi izin sayfasına gider, refresh token mühürlenir, access token Redis'te kısa ömürlüdür. Webhook doğrulaması ortak katmandadır (HMAC + 300 sn pencere, paylaşılan anahtar sabit zamanlı karşılaştırma, SQS); gövde **yalnız ipucudur**, kayıt API'den yeniden okunur (adr/0092 §4).

**Tekillik.** Her yazma çağrısı `sha256(channel, market, kind, key, content_hash | stock_price_hash)` anahtarı taşır; başarıyla gitmiş anahtar yeniden gönderilmez. Sipariş içe almada tekillik **uzak sipariş numarasıdır**, paket kimliği değil: bölünen pakette, kısmi iptalde ve "tedarik edilemedi"de yeni paket kimliği doğar, aynı sipariş ikinci kez açılmamalıdır (inceleme #1; tablolar §4).

**Para birimi ve dil (F19, docs/24).** Pazaryerine giden fiyat o pazaryerinin para biriminde sunucuda hesaplanır: önce varyantın o para birimindeki fiyatı, yoksa TRY × `exchange-rates`, sonra kanal kuralı ve yuvarlama; kur kaynaklı fiyat "kurdan" rozetiyle görünür. TRY fiyatı olmayan varyant TR kanalına gönderilmez (`no_try_price`); TRY fiyatı ya da TR bölgesi olmayan mağaza TR kanalı bağlayamaz (inceleme #29). İçerik dili `capabilities.languages`'tan; o dilde çeviri yoksa ilan gönderilmez ("çeviri eksik"). İçe alınan tutar pazaryerinin para biriminde olduğu gibi yazılır (adr/0092 §2).

## 3. Ortak kullanıcı standardı (her kanalda aynı; atlanmaz)

**Tek ekran kalıbı.** Ayarlar > Satış kanalları > *Kanal*: aynı beş sekme, yeteneğe göre gizlenen parçalar: **Bağlantı** · **Eşleme** (kategori/özellik/marka) · **Ürünler** · **Sorunlar** · **Kurallar**. Siparişler ve iadeler mevcut ekranlarda kanal rozeti ve filtresiyle görünür. Bileşenler `apps/panel/src/features/marketplaces/` altında kanal adı almayan ortak bileşenlerdir; kanal yalnız bağlantı formunu ve yetenek bildirimini getirir (rota ve iş türü adlarının kanaldan bağımsızlaşması PR #635'te).

**Her başarısızlık için aynı dört şey:**
1. **Zil bildirimi** (adr/0020 `feed`), **gruplu**: aynı kanal + tür + 1 saat tek bildirim ("Trendyol 3 ürünü reddetti"). Grup `ALERT_GROUPS.marketplaces: ["marketplaces."]`.
2. **E-posta**: "Pazaryeri sorunları" ayarı: anında gruplu (varsayılan) | günlük özet | kapalı (§7 karar 4).
3. **Sorun listesi**: Sorunlar sekmesi; satır başına ürün/sipariş, özetimiz, pazaryerinin metni **aynen**, ilk/son görülme, deneme sayısı, "düzelt" bağlantısı.
4. **Tek tıkla yeniden dene**: satır başına ve toplu; `transient` olmayanlar düzeltildikten sonra elle.

| Olay | `trigger_type` (`marketplaces.` önekli) | Ne zaman |
|---|---|---|
| İlan reddedildi / moderasyon reddi | `listing_rejected` | Kalem sonucu ya da uzlaştırma okuması |
| Gönderim öncesi denetim geçmedi (barkod eksik ya da başka varyantta, ürün yayında değil, stok izleme, eşleme, marka, kargo firması, görsel) | `listing_invalid` | Gönderim öncesi; pazaryerine hiç gitmez (T-P3) |
| Ek belge isteniyor | `listing_needs_document` | Sorun kodu `needs_document` |
| İlan pazaryerinde satıştan kaldırıldı | `listing_delisted` | Uzlaştırma işi bizim bilmediğimiz kapanışı görünce |
| Eşleme eksik (zorunlu özellik yeni eklendi ya da değer düştü) | `mapping_incomplete` | Haftalık katalog yenilemesi (bugün yalnız `logger.warn`) |
| Stok/fiyat gönderilemedi | `stock_price_failed` | Kalıcı hata ya da 3 deneme sonra |
| Sipariş alınamadı (eşleşmeyen SKU dahil) | `order_import_failed` | Hemen |
| Fazla satış (sipariş geldi, stok yok) | `oversold` | Hemen; sipariş yine açılır (adr/0092 §11) |
| Toplama başladıktan sonra iptal | `order_cancelled_after_pick` | Hemen (paket hazırlanıyor olabilir) |
| Kargoya verme süresi yaklaşıyor | `ship_by_approaching` | `ship_by_at`'ten 24 sa ve 4 sa önce, paket hâlâ açıksa |
| Yeni iade talebi | `claim_new` | Talep içe alınınca (gruplu) |
| Kargo/fatura bildirilemedi | `fulfillment_push_failed` | 3 deneme sonra; süre yaklaşıyorsa hemen |
| Kimlik geçersiz | `credentials_invalid` | Eşik aşılınca (aşağıda); kanal duraklar |
| Erişim reddedildi (403: IP, izin, User-Agent) | `access_forbidden` | Aynı eşik; metin ayrı, "anahtarı yenile" demez |
| Webhook pazaryerinde pasif | `webhook_inactive` | Sağlık çağrısı görünce; önce kendisi yeniden kaydeder |
| Uzun oran sınırı | `rate_limited_long` | 30 dk'dan uzun |
| Sipariş penceresi kaçtı | `import_gap` | Duraklama/askı sonrası geri doldurma pencereyi aşınca |
| Eşitleme durdu | `sync_stalled` | Son başarılı eşitleme > 3 × aralık |

**401/403 eşiği** (inceleme #13). Tek 401 kanalı durdurmaz: pazaryeri kesintisinde ya da geçici engelde sahte 401/403 görülür. Kural: **ardışık 5 hata ve ilk hatadan bu yana ≥15 dk** → kanal `suspended_auth` olur, yazma işleri durur. Bu durumda her 30 dk'da bir `checkAccount` denenir; başarılıysa kanal **kendiliğinden** açılır ve bildirim kapanır. Sipariş çekme denemesi de bu döngünün parçasıdır (kimlik geçerliyse sipariş kaçmaz). Eşikler sabit, ayarlanmaz; S1'de testle.

**Duran işi duran iş bildiremez.** Worker durursa `sync_stalled` hiç üretilmez. Bu yüzden her kanalın "son başarılı eşitleme yaşı" (tür başına) sağlık ucuna (`/health` ayrıntısı) ve üst panelin mağaza özetine çıkar; eşiği üst panel izler ve platform tarafında uyarır (S1).

**Durum rozetleri** (ürün × kanal, tek kelime): `taslak` · `gönderiliyor` · `onayda` · `yayında` · `reddedildi` · `belge bekliyor` · `satıştan kalktı` · `hata` · `duraklatıldı` · `çeviri eksik` · `pazaryerinde farklı`. Üstüne gelince son sorun ve pazaryeri metni.

**Bilgilendirme kuralları:**
- **Elle düzenleme uyarısı:** "Pazaryeri panelinde yaptığınız **stok ve fiyat** değişiklikleri en geç bir sonraki uzlaştırmada (≤30 dk) bizdeki değerle değiştirilir. **İçerik** değişiklikleri kendiliğinden ezilmez; ürün 'pazaryerinde farklı' rozeti alır, siz gönderirsiniz." İlk bağlantıda onay kutusu. (Eski metin "bir sonraki eşitlemede ezilir" yanlıştı: hash yüzünden bizde değer değişmedikçe gönderim olmaz; inceleme #5.)
- **Onay süresi bilgisi:** `listingApproval` olan kanalda "Onay genelde X saat–Y gün sürer".
- **Eşitleme gecikmesi:** her sekmenin başında "Son eşitleme: stok 2 dk önce · sipariş 4 dk önce · ilan 1 sa önce" (`marketplace_sync_run`); eşik aşılınca sarı, durunca kırmızı.
- **Kanalı duraklat:** ilan ve stok/fiyat gönderimi durur; **sipariş içe alma ve paket bildirimleri sürer** (satılmış siparişin teslimi bekleyemez); webhook kabul edilir. Ayrı seçenek "duraklat ve stokları 0'la" (tatil modu). Paket askısı ve bayrak kapanışı için adr/0092 §7.
- **Kanal başına fiyat kuralı ve stok tamponu:** % + sabit, yuvarlama, varyant ezmesi; tampon varsayılan 0. Önizleme: "120,00 ₺ → 138,90 ₺".
- Basit alternatif: "yalnız sipariş al" modu (ilan ve stok gönderimi kapalı, mevcut ilanlar `readListings` ile eşlenir).

## 4. Ortak veri modeli

**PR #635'te yapılanlar** (P2): uzak kimlikler metin, `market` sütunu (`default`), ortak tipler `lib/marketplaces/types.ts`'te. Aynı PR'da ayrıca: `brand_remote_id`'nin kategori eşlemesinden çıkması (#10), `kind: "attribute" | "option"` ayrımı (#11), `channel` kısıtına `'n11'` (#25), `suspicious_shrink` çıkışı (#23), `seen_at` (#24).

**Sonraki tablolar** (hepsinde `channel`, `market`):

| Tablo | Alanlar ve kural | PR |
|---|---|---|
| `marketplace_channel` | P2'deki satır + `state` (`active`/`paused`/`paused_zero`/`suspended_auth`/`suspended_plan`), `bound_instance` (adr/0092 §10), `webhook_id`, `last_order_poll_at`, `last_order_window_end`. Kanal × market başına **tek hesap** (bilinçli sınır, inceleme #29). | S1 |
| `marketplace_issue` | `subject_type` (`listing`/`order`/`package`/`account`/`job`), `subject_id`, `code`, `remote_code`, `text`, `transient`, `attempts`, `first_seen_at`, `last_seen_at`, `resolved_at`, `notified_group_key`. Sorunlar sekmesi, yeniden dene ve gruplama buradan. | S1 |
| `marketplace_sync_run` | `kind` + `market`; eşitleme yaşı buradan. | S1 |
| `marketplace_listing` | `variant_id`, **`remote_key`** (`listingKey`'e göre barkod ya da stockCode; gönderildiği anda donar), `barcode` (bilgi), `remote_group_id`, `remote_listing_id`, `status` (rozet kümesi), `on_sale`, `issues` json, `submit_ref`, `content_hash` (görsel **dosya kimliğinden**, URL'den değil), `content_dirty_at`, `stock_price_hash`, `last_sent_stock`, `last_sent_price`, `currency`, `remote_category_override`, `price_override`, `last_read_at`. Unique `(channel, market, variant_id)` ve `(channel, market, remote_key)`; barkod tek başına unique değildir (N11 stockCode ile anahtarlar). | T-P3 |
| `marketplace_brand_map` | bizim marka → uzak marka kimliği ya da serbest metin (PR #635'teki karar #10'un devamı). | T-P3 |
| `marketplace_order` | `remote_order_number`, `order_id` (Medusa), `currency`, `remote_total`, `remote_status`, `buyer_kind` (`individual`/`corporate`), `imported_at`. **Unique `(channel, market, remote_order_number)`**: bir uzak sipariş = bir Medusa siparişi. | T-P5 |
| `marketplace_package` | `marketplace_order_id`, `remote_package_id`, `remote_status`, `last_pushed_status`, `fulfillment_mode` (`marketplace_label`/`own_carrier`), `fulfillment_id`, `ship_by_at`, `cargo_tracking_number`, `invoice_link_sent_at`, **`superseded_by`** (bölünen paketin yenisi). Unique `(channel, market, remote_package_id)`. | T-P5 |
| `marketplace_order_line` | `marketplace_package_id`, `remote_line_id`, `listing_id`, `line_item_id` (Medusa), `quantity`, `cancelled_quantity`, `unit_price`, `seller_discount`, `marketplace_discount`, `commission_amount`, `commission_rate`. Unique `(channel, market, remote_line_id)`. Paket bölününce satır yeni pakete taşınır, Medusa satırı değişmez. Komisyon satır başına saklanır: pazaryerinden geriye yalnız ~1 ay okunabilir. | T-P5 |
| `marketplace_claim` | değişmez; `capabilities.claims` `none` ise kullanılmaz. | T-P8 |

**İlan yaşam döngüsü kuralları** (inceleme #17; T-P3/T-P4'te testle):
- **Barkodsuz varyant:** `listingKey: "barcode"` olan kanala gönderilmez, "barkod eksik" sorunu düşer.
- **İlan sonrası barkod/SKU değişimi:** `remote_key` donmuştur; değişim "kimlik değişti" sorunu olur. Panel iki yol sunar: eski ilanı stok 0'la kapat + yeni ilan aç, ya da değişikliği geri al. Kendiliğinden yeni ilan açılmaz.
- **Ürün silindi ya da taslağa alındı:** stok 0 gönderilir, ilan `duraklatıldı`; satır silinmez (geçmiş siparişler ona bağlı).
- **`manage_inventory=false`, set ürün:** MVP'de gönderilmez ("stok izlenmiyor" / "set desteklenmiyor" sorunu).
- **Çok depo:** satılabilir = kanalın sales channel'ına bağlı stok lokasyonlarının toplamı − rezerve (bağ `connect`'te kurulur; pazaryeri.md §6).
- **Kategori:** çok kategorili üründe `catalog-extension`'ın `primary_category`'si; ürün bazında `remote_category_override` eşlemeyi ezer (T-P3).
- **Sipariş eşlemesi** `marketplace_listing.remote_key` üstündendir; bulunamazsa `unmatched_sku` sorunu, sipariş "elle eşle"de bekler.

## 5. Ortak test standardı

- **Sahte sunucu her pazaryeri için** `packages/testing/src/<kanal>/`, `pnpm dev:<kanal>`; aynı senaryo düğmeleri: gecikmeli onay, kalem reddi, `needs_document`, ilanın satıştan kaldırılması, paket bölme, kısmi iptal, 401 serisi, 403, 429 + `Retry-After`, 5xx, sayfalama + `truncated`, yinelenen webhook, webhook pasife düşme.
- **Ortak sözleşme paketi** `integration-tests/http/marketplace-contract.spec.ts` (`carrier-contract.spec.ts` kalıbı): hesap sınama, katalog satırları, ilan gönder → sonuç → `readListings`, stok-fiyat tekilliği ve `already_sent`, sipariş poll + webhook = tek sipariş, **bölünen paket = aynı sipariş**, eski siparişin iptali pencerede görünür, kargo/fatura, iptal, `IssueCode` eşlemesi, oran sınırı. Yetenekte olmayan senaryo atlanır (raporlanır). S1'de Trendyol ve N11'in okuma senaryolarıyla açılır.
- **Birim:** ürün → payload, sipariş → Medusa girdisi (toplam kuruşu kuruşuna), fiyat kuralı + kur, durum çevirisi, 401 eşiği, hata eşlemesi (belgedeki örnek gövdelerle).
- **Abone izin tablosu testi:** `order.placed` dinleyen her abone tabloda olmak zorunda (adr/0092 §9; T-P5).
- **Kullanıcı standardı testi:** her `trigger_type` için gruplama, e-posta ayarı, yeniden dene, rozet değişimi.
- **Gerçek hesapla doğrulama** F16 düzeninde, kanal başına kontrol listesiyle (docs/25). Trendyol stage sabit IP ister: stage denemesi sabit çıkışlı makineden ya da doğrudan müşteri hesabıyla yapılır.

## 6. Yol haritası ve PR sırası (Trendyol + N11; inceleme sonrası)

| Sıra | İş | Tahmin (iş günü) |
|---|---|---|
| S0 | Bu standart, pazaryeri.md, adr/0092 güncellemesi, KVKK satırı (PR #636). PR #635 kendi bulgularını (#9–#11, #23–#25) kapatıp birleşir. | 1 |
| S1 | **N11 ön incelemesi (ilk yarım gün):** kendi taşıyıcı + takip no REST'te var mı, SOAP kapanış takvimi, deneme ortamı, sipariş durum listesi, barkod zorunluluğu; sonuç §1'e ve buraya yazılır. Sonra ortak çekirdek: `adapter.ts` + `createAdapter`, `types.ts`, Redis oran kovası, grup başına devre kesici, `MarketplaceIssue`, `marketplace_issue`/`sync_run`/kanal `state` + `bound_instance`, 401/403 eşiği, bildirim grubu, sağlıkta eşitleme yaşı, sözleşme test iskeleti; Trendyol arayüze oturur; **N11 salt-okuma yarısı** (`checkAccount`, katalog, `readListings`, `fetchOrders`/`getOrder`) + sahte N11 iskeleti. | 4–5 |
| T-P3 | İlanlar: gönderim, `pollListings`, `readListings` + `marketplace-listings-reconcile` işi, marka eşleme, kategori ezmesi, ortak panel sekmeleri | 4–5 |
| T-P5 + T-P4 | Sipariş içe alma (tablolar, `createOrderWorkflow` yolu, abone izin tablosu, fazla satış), **hemen ardından ya da aynı PR'da** stok-fiyat: "önce sipariş çek, sonra stok gönder" | 5–6 |
| T-P6 | Webhook ucu + kayıt + pasif kontrolü | 1–2 |
| T-P7a/b/c | Paket durumu (çeviri tablosu, Picking) · fatura (link/numara) · kargo (anlaşmalı etiket / kendi taşıyıcı) | 4–5 |
| T-P7b ek | PR #644 incelemesinden ertelenen iki madde, T-P6/T-P7b birleşmeden önce kapanır. **O6:** kısmi iptalde Medusa siparişi ve tahsilat düzeltilir (iptal edilen adet sipariş düzenlemesiyle düşer, sistem sağlayıcısında kısmi iade kaydı); o zamana dek gönderim ve fatura kuyruğu iptal edilen adedi `marketplace_order_line.cancelled_quantity`'den süzer. **D6:** KVKK silme talebi pazaryeri siparişini müşteri kaydıyla bulamaz (müşteri açılmaz); silme akışına telefon ya da ad + sipariş no ile arama eklenir (`docs/kvkk-envanter.md` "pazaryeri alıcısı"). | 1–2 |
| T-P8 | İptal, tedarik edilemedi, iadeler | 2–3 |
| N | N11 kalan: ilan, stok-fiyat, paket durumu, kargo, SOAP (fatura, iade, soru) | 8–10 |

Toplam: Trendyol P3–P8 **~18–22**, N11 (S1 yarısı hariç) **~8–10** iş günü. Önceki 10–13 / 5–7 tahmini uzlaştırma, sipariş tabloları, abone filtresi ve P7 bölünmesini saymıyordu. HB, Amazon, Etsy sırası §7 kararlarındaki "sonra" kapsamındadır; bu tabloya girmez.

**Doğrulanacak (D) listesi ve PR'ı:** Trendyol `Awaiting` paketin okunabilirliği ve "son değişime göre" sorgu (T-P5) · `createOrderWorkflow`'un rezervasyon yapıp yapmadığı, e-postayla müşteri açıp açmadığı, `allow_backorder` davranışı (T-P5, Context7) · fatura matrahı alanı (T-P7b) · onaylı ilanın içerik güncellemesiyle yeniden onaya düşmesi (T-P3) · kısmi iptal/tedarik edilemedi sonrası paket kimliği (T-P8) · Medusa zamanlanmış işlerin üst üste binmesi (S1) · N11 maddeleri (S1 ön incelemesi) · einvoice linkinin kalıcı ve oturumsuz olması (T-P7b).

## 7. Sahip kararları (2026-12-01)

1. **Kapsam (şimdi):** yalnız **Trendyol** ve **N11**. Şirket henüz yok; ikisi de satıcının kendi anahtarıyla bağlanır, platform başvurusu gerekmez. Canlı deneme müşterilerin anahtarlarıyla.
2. **Sonra (şirket kurulunca):** Hepsiburada (entegratör kaydı), Amazon (public developer, şirket ve sicil no şart), Etsy Commercial Access. İdefix, Pazarama, Çiçeksepeti şimdilik yok. Araştırma `pazaryeri-listesi.md`'de durur.
3. **Yurt dışı siparişte fatura:** başlangıçta dışarıda kesilir; biz yalnız durumu göndeririz.
4. **Sorun e-postası:** mağaza seçer: anında gruplu (varsayılan) | günlük özet | kapalı. Panel zili her zaman anında; "sipariş alınamadı" e-postası kapalı değilse her zaman anında.
5. **Ortak altyapı:** tek veri modeli, tek sorun/bildirim servisi, tek panel kalıbı; pazaryerine özel yalnız adaptör (API çevirisi) ve sahte sunucusu.

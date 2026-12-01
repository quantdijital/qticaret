# Uygulama planı: Pazaryeri entegrasyonu (Trendyol → Hepsiburada → N11 → Amazon TR)

> Durum: **öneri, kod yok** (2026-12-01). Yol haritasında F19'un ilk maddesi (docs/03), eksik analizinde "ikas'ın ana argümanı" (docs/20 §2, docs/15). Başlamadan önce ADR yazılır (aşağıda).
> Dış API bilgileri 2026-12-01'de okundu. Trendyol bilgileri resmi belgeden alındı (developers.trendyol.com). Hepsiburada ve N11 belgeleri oturum açmadan okunamadı (403), o bölümler **doğrulanmadı**. Medusa v2 API'si hakkındaki her iddia ilgili PR'da Context7 ile doğrulanır.

## 1. Rakipler ne yapıyor, biz neyi yapıyoruz

| Özellik | ikas | Ticimax | IdeaSoft | Bizde MVP |
|---|---|---|---|---|
| Ürünü pazaryerine gönderme | ✅ | ✅ | ✅ | ✅ |
| Kategori ve özellik eşleme | ✅ | ✅ | ✅ | ✅ |
| Ortak stok, satışta tüm kanallarda düşme | ✅ (satış kanalı modeli) | ✅ | ✅ | ✅ |
| Kanala özel fiyat (% / sabit ekleme) | ? | ✅ komisyon ekleme | ✅ oran/çarpan | ✅ |
| Siparişi panele alma, durum geri bildirimi | ✅ | ✅ | ✅ | ✅ |
| Fatura linki ve kargo takip no gönderme | ? | ✅ | ✅ | ✅ |
| İade talebini görme, onaylama ya da reddetme | ? | ✅ | ✅ | ✅ görme + onay; ret sonra |
| Soru-cevap | — | ✅ | ✅ | sonra |
| Pazaryerine özel ürün adı, daha düşük stok gönderme | — | ✅ | — | sonra (ayar) |
| Ödeme vadesi/cari raporu | — | ✅ | — | sonra |

Ortak çekirdek ilk beş satırdır; MVP bu çekirdeği kapsar. ikas'ın "satış kanalı" modelini (tek stok, kanal bazında rapor) Medusa'nın sales channel kavramıyla karşılarız.

## 2. Kapsam

**MVP: Trendyol.**
1. **Bağlantı.** Panelden API key, secret ve satıcı numarası girilir. Bağlantı doğrulanır ve sağlık sayfasında görünür.
2. **Kategori ve özellik eşleme.** Trendyol'un kategori ağacı ve özellikleri önbelleğe alınır. Bizim kategori yaprağı Trendyol yaprağına eşlenir. Bizim attribute ve option'lar Trendyol özellik ve değerlerine eşlenir. Marka eşlemesi de bu adımdadır.
3. **Mevcut ilanları barkodla eşleme.** Satıcının Trendyol'da zaten ilanı varsa ilk iş budur; ilan yeniden yaratılmaz.
4. **Ürün gönderme.** Ürün V2 kullanılır (V1 2026'da kapandı). Gönderim toplu yapılır (en çok 1000 ürün), sonuç `batchRequestId` ile izlenir. Kalem bazındaki hata panelde görünür.
5. **Stok ve fiyat senkronu.** Yalnız değişenler gönderilir. Kanal fiyat kuralı uygulanır.
6. **Sipariş alma.** Webhook kullanılır, güvenlik ağı olarak periyodik çekme de vardır. Siparişler Medusa'da "Trendyol" satış kanalıyla açılır ve stok rezerve edilir.
7. **Sipariş yaşam döngüsü.** Picking ve Invoiced (fatura no) bildirilir. Fatura linki e-fatura modülümüzden gönderilir. Kargo iki yoldan yürür: Trendyol anlaşmalı kargo (etiket Trendyol'dan) ya da kendi taşıyıcımız (Aras/Yurtiçi, takip no). İptal ve tedarik edilemedi (UnSupplied) durumunda rezervasyon bırakılır.
8. **İadeler.** Talepler çekilir ve panelde listelenir. Panelden onaylanır. Onaylanan talep bizim iade kaydımıza (`return-requests`) bağlanır.

**Sonra:**
- İade reddi (dosya yükleme zorunlu)
- Soru-cevap
- Cari/hakediş raporu
- Pazaryerine özel ad/açıklama
- Kanala daha az stok gönderme
- Trendyol Luxe/Go
- Hepsiburada, N11, Amazon TR. Her biri aynı adaptör arayüzüne yeni bir sağlayıcı olarak eklenir.

**Kapsam dışı:** pazaryerinden bizim kataloğa ürün aktarmak (ürünün kaynağı bizim katalog), XML ile senkron, pazaryeri reklam ve kampanya yönetimi.

## 3. Trendyol API özeti (resmi belge, 2026-12-01)

| Konu | Bilgi |
|---|---|
| Taban adres | `https://apigw.trendyol.com/integration/...`; deneme ortamı `stageapigw.trendyol.com`. Deneme ortamı IP izin listesi ister; sabit IP olmadan 503 döner. |
| Kimlik | Basic auth (API key + secret) ve satıcı numarası. `User-Agent: <sellerId> - <Entegratör adı>` ya da `- SelfIntegration` zorunlu, yoksa 403. |
| Ürün V2 | `POST /product/sellers/{id}/v2/products` (≤1000 kalem), `GET .../batch-requests/{batchId}`. Batch sonucu yalnız 4 saat görülebilir. Ürün onaya düşer. Varyantlar ortak `productMainId` taşır. Özellik bayrakları: `slicer`, `varianter`, `required`, `allowCustom`. |
| Katalog | `/product/product-categories`, `/product/categories/{id}/attributes`, `.../values`, `/product/brands/by-name`. Belge haftalık yenilemeyi öneriyor. |
| Stok ve fiyat | `POST /inventory/sellers/{id}/products/price-and-inventory`: istek başına ≤1000 SKU, ≤20.000 adet stok. Aynı gövde 15 dk içinde tekrarlanırsa hata döner. |
| Sipariş | `GET /order/sellers/{id}/v2/orders`: tarih aralığı ≤2 hafta, geriye ≤1 ay, sayfa ≤200, toplam ≤10.000 kayıt. Toplu tarama için `orders/stream` (cursor). Awaiting/Verified paket henüz işlenmez. |
| Paket | `PUT .../shipment-packages/{id}` yalnız Picking → Invoiced (`invoiceNumber`) kabul eder. Fatura linki `POST /sellers/{id}/seller-invoice-links` ile gider; tekrarında 409 döner. Anlaşmalı kargoda etiket `createCommonLabel`/`getCommonLabel` ile alınır. Bölünen pakette yeni packageId oluşur. |
| İade | `GET /order/sellers/{id}/claims`. Onay `PUT /claims/{id}/items/approve`. Ret `POST /claims/{id}/issue` (sebep kodu + dosya); ret sebepleri belgeden çekilir, sabit kodlanmaz. |
| Webhook | Yalnız sipariş paketleri için vardır. Kimlik `API_KEY` (`x-api-key`) ya da Basic; HMAC imza yok. Teslim en az bir kez yapılır, başarısızlıkta 5 dk'da bir yeniden denenir, sürerse webhook pasife düşer. Satıcı başına ≤15 webhook. Belge yanında polling'i de öneriyor. |
| Oran sınırı | Grup bazındadır ve satıcının ilan sayısı katmanına göre değişir (dakikada). Ürün yazma 200–600, stok-fiyat 350–2000; fiyat için ayrıca barkod başına 30/dk. Paket çekme 30–100. İade onay/ret 5/dk. |

**Not:** Trendyol changelog'unda 2026 içinde birden çok servis kesintisi ve alan değişikliği kayıtlı (menşei alanı 16.12.2026'dan itibaren zorunlu; `deliveryOption`). Her PR'da changelog yeniden okunur.

## 4. Mimari ve veri modeli

Mevcut kalıplar örnek alınır:
- `google-merchant` (ürün senkronu, gönderilenin hash'i, son çalışma kaydı)
- `integration-credentials` (zarflı sır saklama, adr/0027, adr/0061 §4.4)
- `lib/clients` (zaman aşımı, yeniden deneme, `Retry-After`, devre kesici, redaksiyon)
- `webhook-events` (tekrar eden bildirimi tanıma)
- `async-job` (uzun iş, ilerleme)
- `packages/testing/src/*` sahte sunucular

**Katmanlar:**
- `lib/marketplaces/<kanal>/`: istemci, eşleme ve durum çevirisi. Saf koddur ve birim testlidir.
- `lib/marketplaces/adapter.ts`: kanaldan bağımsız `MarketplaceAdapter` arayüzü (`listCategories`, `pushListings`, `pollBatch`, `pushStockPrice`, `fetchOrders`, `updatePackage`, `sendInvoiceLink`, `fetchClaims`, `approveClaim`). İlk sürümü yalnız Trendyol'dan çıkar, Hepsiburada gelince genelleştirilir. Peşin soyutlama yapılmaz.
- `modules/marketplace`: aşağıdaki tablolar.
- `workflows/marketplace/*`: iş mantığı.
- `jobs/marketplace-*`: zamanlanmış işler.
- `api/admin/marketplaces/*`: ince route'lar.
- `api/hooks/trendyol`: webhook ucu.

**Tablolar** (`modules/marketplace`, adlar taslak):

| Model | Alanlar (özet) | Not |
|---|---|---|
| `marketplace_channel` | `channel` (`trendyol`…), `sales_channel_id`, `enabled`, `price_rule` (json: `markup_percent`, `markup_fixed`, `rounding`, `price_source`), `stock_buffer`, `cargo_mode` (`marketplace`/`own`), `last_order_poll_at`, `webhook_id` | Kanal başına tek satır. Sırlar burada tutulmaz. |
| `marketplace_category_cache` | `channel`, `remote_id`, `parent_remote_id`, `name`, `leaf`, `attributes` (json), `fetched_at` | Haftalık yenilenir. Kişisel veri yoktur. |
| `marketplace_category_map` | `channel`, `category_id` (bizim), `remote_category_id`, `attribute_map` (json: bizim attribute/option → remote attr id, değer eşlemesi, sabit değer), `brand_remote_id` | Panelde eşlenir. |
| `marketplace_listing` | `channel`, `variant_id`, `barcode`, `remote_product_main_id`, `status` (`draft`/`pending_batch`/`pending_approval`/`active`/`rejected`/`error`/`paused`), `content_hash`, `stock_price_hash`, `last_sent_stock`, `last_sent_price`, `last_error` (json: kod + mesaj), `batch_request_id`, `price_override` (nullable) | Ürün-ilan bağı. Unique (`channel`, `variant_id`) ve (`channel`, `barcode`). |
| `marketplace_order` | `channel`, `remote_order_number`, `remote_package_id`, `order_id`, `remote_status`, `last_pushed_status`, `cargo_tracking_number`, `invoice_link_sent_at` | Unique (`channel`, `remote_package_id`). Tekrar eden bildirim ve poll'a karşı tek kayıt garanti eder. |
| `marketplace_claim` | `channel`, `remote_claim_id`, `order_id`, `return_request_id`, `status`, `items` (json, kişisel veri yok) | |
| `marketplace_sync_run` | `channel`, `kind` (`listings`/`stock_price`/`orders`/`claims`), `sent`, `failed`, `error`, `started_at`, `finished_at` | Panelin "son çalışma" bilgisi. |

**Sipariş kaynağı.** Her pazaryeri için bir Medusa sales channel açılır. İçe alınan sipariş bu kanalla oluşur; raporlar ve filtreler kanal üzerinden çalışır. Siparişin Medusa'da açılma yolu P5'te Context7 ile seçilir. Adaylar: mevcut panel siparişi yolu (`workflows/payment-links/open-cart.ts`, sepet + tamamlama) ya da draft order akışı. Ödeme için "pazaryeri tahsil etti" anlamında manuel ve yakalanmış bir ödeme kaydı tutulur. **Tutar istemciden alınmaz kuralının istisnası:** satış fiyatı pazaryerinin belirlediği tutardır. Bu tutar API'den sunucuya gelir ve olduğu gibi yazılır; kanal kuralıyla yeniden hesaplanmaz. ADR'de açıkça yazılır.

**KVKK.** Alıcının adı, adresi ve telefonu sipariş için gereklidir; sipariş kaydının saklama süresine tabidir. Müşteri hesabı açılmaz (misafir sipariş), pazarlama izni yoktur, İYS'ye girmez. `docs/kvkk-envanter.md`'ye "pazaryeri alıcısı" satırı eklenir. Ham API yanıtı loglanmaz; `lib/clients` redaksiyonu kullanılır.

**SEO.** Vitrin SEO'su etkilenmez. Pazaryerine giden açıklama, vitrinle aynı metin olduğu için kopya içerik riski taşır. "Pazaryerine özel açıklama" sonraki ayardır; advisor bu durumda uyarı verebilir (docs/14'e not).

## 5. Senkron yönleri ve çakışma kuralları

| Veri | Yön | Kural |
|---|---|---|
| Ürün içeriği (ad, açıklama, görsel, özellik) | Biz → pazaryeri | Kaynak bizim katalog. `content_hash` değişince yeniden gönderilir. Pazaryerinde elle yapılan değişiklik bir sonraki gönderimde ezilir; panelde bu açıkça yazılır. |
| Stok | Biz → pazaryeri | **Tek doğruluk kaynağı bizim envanter** (Medusa inventory + `stock-ledger`). Gönderilen değer `max(0, satılabilir − stock_buffer)` (satılabilir = stoktaki − rezerve). Pazaryerindeki satış sipariş olarak içeri gelir, rezervasyon açılır, düşen stok tüm kanallara yayılır. |
| Fiyat | Biz → pazaryeri | `satış = yuvarla(temel × (1 + markup_percent/100) + markup_fixed)`. Temel fiyat varyantın TRY fiyatıdır. Liste fiyatı varsa ve indirimli fiyat (adr/0086) aktifse `listPrice`/`salePrice` olarak gider. Varyant bazında `price_override` kuralı ezer. |
| Sipariş | Pazaryeri → biz | Pazaryeri kaynaktır. Bizdeki durum geri bildirilir: Picking, Invoiced, takip no, fatura linki. |
| İptal | Pazaryeri → biz | Pazaryerinde iptal edilen paket bizde iptal edilir ve rezervasyon bırakılır. Bizde iptal edilecekse pazaryerine "tedarik edilemedi" yolu kullanılır (P8'de belgeden doğrulanır). |
| İade | Pazaryeri → biz, karar biz → pazaryeri | Talep pazaryerinden gelir. Onay bizden gider ve stok iadesi bizim iade akışımızla yapılır. |

**Yarış durumları:**
- Stok ve fiyat gönderimi kanal başına sıraya alınır (Redis kilidi ya da `async-job` tekilliği; mevcut `workflows/locking` incelenir).
- Son yazan kazanır, ama gönderilen değer her seferinde envanterden **yeniden okunur**; olay yükü taşınmaz.
- Aynı gövdeyi 15 dk içinde tekrarlama hatasına karşı `stock_price_hash` tutulur.
- Fazla satış riski (aynı anda iki kanalda son ürünün satılması) `stock_buffer` ile azaltılır; varsayılanı sahip kararıdır.

## 6. Workflow'lar ve telafi

| Workflow | Adımlar | Telafi |
|---|---|---|
| `connectMarketplaceWorkflow` | Sırrı kaydet → sağlık çağrısı → sales channel'ı yoksa aç → webhook kaydı | Webhook kaydı başarısızsa sales channel ve sırlar geri alınır; webhook yaratıldıysa silinir. |
| `pushListingsWorkflow` | Seçili varyantları doğrula (eşleme tam mı) → payload kur → gönder → `pending_batch` + `batchRequestId` | Gönderim reddedilirse durum `error`'a döner. Batch başarısız kalemler bir sonraki işte ayrıştırılır. Uzaktaki "geri alma" yoktur, ilan pasife çekilir. |
| `syncStockPriceWorkflow` | Değişenleri hash ile seç → 1000'lik paketler → gönder → hash'leri yaz | Telafi gerekmez (idempotent, bir sonraki çalışma yeniden dener). Hash yalnız kalem `SUCCESS` olunca yazılır. |
| `importMarketplaceOrderWorkflow` | `marketplace_order` kaydını kilitle (unique) → varyantları barkodla bul → sipariş + rezervasyon → bağla | Sipariş oluşup bağlama başarısız olursa sipariş iptal edilir ve rezervasyon bırakılır. Eşleşmeyen barkodda sipariş "elle eşle" durumunda bekletilir, yarım sipariş açılmaz. |
| `pushPackageStatusWorkflow` | Bizdeki durum → Picking/Invoiced/takip no/fatura linki | Pazaryeri çağrısı en son adımdır, geri alınmaz. Başarısızsa durum kuyrukta kalır ve yeniden denenir. |
| `syncClaimsWorkflow` / `approveClaimWorkflow` | Çek → `return-requests` kaydı; onay → pazaryeri çağrısı → bizde iade kabul | Pazaryeri onayı reddederse bizdeki iade kabulü geri alınır. |

## 7. İşler, oran sınırı, yeniden deneme

**Zamanlanmış işler (yalnız kanal açıksa, `planModeFor` askıda değilse):**
- `marketplace-stock-price`: 2–5 dk; ayrıca stok ve fiyat değişiminde abonelikle (`stock-ledger`, fiyat olayı) erkene çekilir.
- `marketplace-orders-poll`: 5–10 dk, güvenlik ağı.
- `marketplace-batches`: 2 dk; batch sonucu 4 saat görüldüğünden kaçırılmamalı.
- `marketplace-claims`: 30 dk.
- `marketplace-catalog-refresh`: haftalık.

**Oran sınırı.** Kanal ve grup başına token bucket kurulur (`lib/security/rate-limit` ya da Redis). Sınırlar ayarlanabilir; varsayılan en düşük katmandır.

**Yeniden deneme.** `lib/clients/retry.ts` kullanılır (429/5xx, `Retry-After`) ve devre kesici açılır. Kalıcı hata (4xx doğrulama) yeniden denenmez; kalemin `last_error`'ına yazılır.

**Webhook ucu.** `POST /hooks/trendyol/:token`, `x-api-key` ile sunucunun ürettiği ve zarfla saklanan anahtarı doğrular. `webhook` hız profili ve `webhook-events` ile tekrar tanıma kullanılır. Gövde yalnız ipucudur: paket API'den yeniden okunur (imza olmadığı için gövdeye güvenilmez).

## 8. Sırlar

- `integration-credentials`'a `trendyol` sağlayıcısı eklenir. Sırlar `api_key`, `api_secret` ve webhook anahtarıdır; ayar `seller_id`. Zarfla mühürlenir; log ve hata metnine girmez (`safe-log.ts`).
- Panelde bir kez girilir, maskeli gösterilir. Yanlış anahtar alan bazında reddedilir (`account-check.ts` kalıbı).
- `TRENDYOL_BASE_URL` yalnız geliştirmede değiştirilebilir, canlıda reddedilir (BasitKargo K1 kalıbı). Giden istekler `safeFetch`/`lib/clients` üzerinden yapılır.

## 9. Özellik bayrağı

- `marketplaces`: owner `platform`, plana bağlı (F17). Kapalıyken panel menüsü gizlenir, işler çalışmaz, webhook 404 döner.
- Kanal bazında `marketplace_channel.enabled` (mağaza sahibi) ayrıca vardır. Sektöre özel kod yazılmaz; kategori ve özellik eşlemesi veridir.

## 10. Panel (sade)

**Ayarlar > Satış kanalları > Trendyol:**
1. **Bağla:** anahtar, secret, satıcı no; durum ve son senkron.
2. **Kategori eşle:** soldaki bizim kategoriler, sağda aranabilir Trendyol ağacı. Seçince zorunlu özellikler listelenir; her biri bizim alana ya da sabit değere bağlanır. Eksik zorunlu özellik kırmızı gösterilir.
3. **Ürünler:** ürün listesinde kanal sütunu ve toplu işlemler ("Trendyol'a gönder", "durdur"). Durum rozetleri: gönderiliyor, onayda, yayında, hata.
4. **Hatalar:** pazaryerinin mesajı Türkçe ve tek satır; "düzelt" bağlantısı ürüne ya da eşlemeye gider.
5. **Fiyat kuralı:** % ve sabit ekleme, yuvarlama, stok tamponu. Varsayılanlar: %0, 0, yuvarlama yok, tampon sahip kararı.

**Siparişler:** kanal rozeti ve filtresi. Pazaryeri siparişinde kargo kartı `cargo_mode`'a göre "Trendyol etiketi" ya da bizim taşıyıcı olarak çıkar.

**İadeler:** pazaryeri talepleri mevcut iade ekranında kanal rozetiyle görünür.

Bütün metinler i18n anahtarıyla yazılır; Vazgeç düğmesi kırmızıdır.

## 11. Testler

- **Sahte Trendyol** (`packages/testing/src/trendyol`, `pnpm dev:trendyol`): kategori/özellik, ürün V2 + batch (gecikmeli `COMPLETED`, kalem `FAILED`), stok-fiyat (15 dk tekrar hatası, 429), v2 orders (sayfalama, 2 hafta sınırı), paket güncelleme sırası, fatura linki 409, claims, webhook gönderici.
- **Birim:** eşleme (ürün→payload, sipariş→Medusa girdi), fiyat kuralı ve yuvarlama, stok tamponu, hash, durum çevirisi.
- **HTTP entegrasyon:**
  - bağlan/yanlış anahtar
  - ilan gönder → batch sonucu
  - stok değişince gönderim
  - webhook + poll aynı paketi getirince tek sipariş
  - iptal → rezervasyon bırakılır
  - iade onayı
  - bayrak kapalı → 404
- **Sözleşme testi:** belgedeki örnek yanıtlarla. `MarketplaceAdapter` için ortak sözleşme paketi kurulur (`carrier-contract.spec.ts` kalıbı); HB ve N11 aynı paketi geçer.
- **Güvenlik:** sipariş, ödeme kaydı, sırlar ve webhook dokunduğu için P1, P5, P6 ve P8'de `security-reviewer` zorunludur.

## 12. PR sırası (küçük, bağımsız)

| PR | İçerik | Güvenlik incelemesi |
|---|---|---|
| P0 | ADR: kanal modeli, sipariş tutarı istisnası, stok tek kaynak, webhook güvenliği, KVKK. Numara `adr/README.md`'de ayrılır. | — |
| P1 | `lib/marketplaces/trendyol` istemci (auth, User-Agent, oran sınırı, yeniden deneme), credentials sağlayıcısı, sağlık, sahte sunucu iskeleti, bayrak | Evet |
| P2 | `modules/marketplace` + migration; kategori/özellik önbelleği; eşleme API'si ve panel ekranı | Hayır |
| P3 | Mevcut ilanları barkodla eşleme + ilan gönderme + batch işi + hata listesi | Hayır |
| P4 | Stok-fiyat senkronu, fiyat kuralı, tampon, abonelikler | Hayır (para hesabı testli) |
| P5 | Sipariş içe alma (poll), sales channel, rezervasyon, KVKK satırı | Evet |
| P6 | Webhook ucu ve kaydı | Evet |
| P7 | Paket durumu, fatura linki (e-fatura write-back'ten), kargo (anlaşmalı etiket / kendi taşıyıcı) | Evet (kargo) |
| P8 | İptal ve iadeler (çek, onayla, `return-requests` bağı) | Evet |
| P9 | Hepsiburada, adaptörün genelleşmesi (önce resmi belge oturumla okunur) | Evet |
| P10 | N11 (REST), sonra Amazon TR (SP-API, LWA OAuth, EU uç noktası) | Evet |

Kaba süre: Trendyol MVP (P0–P8) ~12–16 iş günü; Hepsiburada ~6–8; N11 ~5–7. Gerçek hesapla deneme F16 düzeninde yapılır.

## 13. Sahibin kararı gereken sorular

1. **Entegratör kaydı:** Trendyol'a "<sellerId> - SelfIntegration" ile mi bağlanılsın (her mağaza kendi yazılımı gibi), yoksa platform Trendyol'a entegratör olarak kaydolup kendi adını mı kullansın? İkincisi resmi başvuru gerektirir, ama oran sınırı ve destek açısından daha sağlamdır.
2. **Plan ve fiyat:** pazaryeri hangi pakette olacak? ikas, Trendyol ve HB'yi orta paketten itibaren veriyor.
3. **Kargo modeli:** ilk müşteri Trendyol'un anlaşmalı kargosunu mu, kendi Aras/Yurtiçi anlaşmasını mı kullanıyor? MVP'de ikisi de mi gerekli?
4. **Fatura:** pazaryeri siparişleri de bizim e-fatura modülümüzden (Paraşüt/BirFatura) mi kesilecek? Evetse fatura linki otomatik gider.
5. **Stok tamponu varsayılanı:** 0 mı, 1 mi?
6. **İlk müşteri:** Trendyol'da ilanı var mı (barkod eşleme önce gelir)? Bıçak kategorisinde Trendyol'un satış kısıtı ya da ek belge şartı var mı?
7. **Sıra:** F18 vitrin ve F16'ya göre bu iş ne zaman başlasın?

Hiçbir anahtar ya da secret belgeye, koda, loga ya da sohbete yazılmaz; yalnızca panelden girilir.

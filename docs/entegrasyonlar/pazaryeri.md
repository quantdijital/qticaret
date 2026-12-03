# Uygulama planı: Pazaryeri entegrasyonu (Trendyol + N11, ortak çekirdek)

> Durum: **bağlayıcı plan** (2026-12-01; bağımsız plan incelemesi işlendi). Yol haritasında F19'un ilk maddesi (docs/03), eksik analizinde "ikas'ın ana argümanı" (docs/20 §2, docs/15). Kararlar adr/0092'de.
> **Bölünme:** adaptör sözleşmesi, ortak veri modeli, bildirimler ve yol haritası `pazaryeri-standardi.md`'dedir (bağlayıcı); bu belge Trendyol API özetini, eşitleme kurallarını, workflow'ları, işleri ve PR sırasını tutar.
> Dış API bilgileri 2026-12-01'de okundu (Trendyol resmi belge). Medusa v2 iddiaları ilgili PR'da Context7 ile doğrulanır; **(D)** = doğrulanacak, yanında PR'ı yazılıdır.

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

Ortak çekirdek ilk beş satırdır; MVP bu çekirdeği kapsar. ikas'ın "satış kanalı" modelini Medusa'nın sales channel kavramıyla karşılarız.

## 2. Kapsam

**MVP: Trendyol, ardından N11** (sahip kararı, standart §7). Trendyol için:
1. **Bağlantı.** API key, secret, satıcı no; sağlık çağrısıyla doğrulanır. TRY fiyatı ve TR bölgesi olmayan mağaza bağlayamaz; kanal başına tek hesap (bilinçli sınır).
2. **Kategori, özellik ve marka eşleme** (P2, PR #635).
3. **Mevcut ilanları eşleme** (`readListings` ile barkoddan); ilan yeniden yaratılmaz.
4. **Ürün gönderme.** Ürün V2, toplu (≤1000), `batchRequestId`; sonuç ve onay/ret uzlaştırma işiyle okunur.
5. **Stok ve fiyat.** Yalnız değişenler; kanal fiyat kuralı; sipariş çekmeden sonra.
6. **Sipariş alma.** Poll + webhook; Medusa'da kanalın sales channel'ıyla açılır, rezervasyon açıkça yapılır.
7. **Sipariş yaşam döngüsü.** Picking, Invoiced, fatura linki, kargo (anlaşmalı etiket ya da kendi taşıyıcı), iptal ve tedarik edilemedi.
8. **İadeler.** Talepler çekilir, panelden onaylanır, `return-requests`'e bağlanır.

**Sonra:** iade reddi (dosya zorunlu), soru-cevap, cari/hakediş, pazaryerine özel ad/açıklama, kanala daha az stok, Trendyol Luxe/Go, kısmi gönderim, set ürün. Hepsiburada, Amazon, Etsy şirket kurulunca (standart §7).

**Pazaryerinden ürün çekme** (2026-12-03, §14): satıcının Trendyol/N11'deki ürünleri kataloğumuza alınır, ilanları bağlı kalır.

**Kapsam dışı:** XML ile senkron, pazaryeri reklam ve kampanya yönetimi.

## 3. Trendyol API özeti (resmi belge, 2026-12-01)

| Konu | Bilgi |
|---|---|
| Taban adres | `https://apigw.trendyol.com/integration/...`; deneme ortamı `stageapigw.trendyol.com`. Deneme ortamı IP izin listesi ister; sabit IP olmadan 503 döner. |
| Kimlik | Basic auth (API key + secret) ve satıcı numarası. `User-Agent: <sellerId> - <Entegratör adı>` ya da `- SelfIntegration` zorunlu, yoksa 403. |
| Ürün V2 | `POST /product/sellers/{id}/v2/products` (≤1000 kalem), `GET .../batch-requests/{batchId}`. Batch sonucu yalnız 4 saat görülebilir. Ürün onaya düşer. Varyantlar ortak `productMainId` taşır. Özellik bayrakları: `slicer`, `varianter`, `required`, `allowCustom`. Oluşturma ve güncelleme ayrı uçtur (`ListingPayload.op`). |
| Katalog | `/product/product-categories`, `/product/categories/{id}/attributes`, `.../values`, `/product/brands/by-name`. Belge haftalık yenilemeyi öneriyor. |
| Stok ve fiyat | `POST /inventory/sellers/{id}/products/price-and-inventory`: istek başına ≤1000 SKU, ≤20.000 adet stok. Aynı gövde 15 dk içinde tekrarlanırsa hata döner. |
| Sipariş | `GET /order/sellers/{id}/v2/orders`: tarih aralığı ≤2 hafta, geriye ≤1 ay, sayfa ≤200, toplam ≤10.000 kayıt. Toplu tarama için `orders/stream` (cursor). Awaiting/Verified paket henüz işlenmez. Son değişime göre sorgu **(D, T-P5)**. |
| Paket | `PUT .../shipment-packages/{id}` yalnız Picking → Invoiced (`invoiceNumber`) kabul eder. Fatura linki `POST /sellers/{id}/seller-invoice-links`; tekrarında 409. Anlaşmalı kargoda etiket `createCommonLabel`/`getCommonLabel`. Bölünen pakette yeni packageId oluşur. |
| İade | `GET /order/sellers/{id}/claims`. Onay `PUT /claims/{id}/items/approve`. Ret `POST /claims/{id}/issue` (sebep kodu + dosya); ret sebepleri belgeden çekilir. |
| Webhook | Yalnız sipariş paketleri. Kimlik `API_KEY` (`x-api-key`) ya da Basic; HMAC yok. En az bir kez teslim, başarısızlıkta 5 dk'da bir yeniden dener, sürerse webhook **pasife düşer**. Satıcı başına ≤15 webhook. |
| Oran sınırı | Grup bazında, satıcının ilan katmanına göre (dakikada). Ürün yazma 200–600, stok-fiyat 350–2000; fiyat için barkod başına 30/dk. Paket çekme 30–100. İade onay/ret 5/dk. |

**Not:** Trendyol changelog'unda 2026'da birden çok kesinti ve alan değişikliği var (menşei 16.12.2026'dan itibaren zorunlu; `deliveryOption`). Her PR'da changelog yeniden okunur. Menşei, marka ve ağırlık binding'i PR #635'te (`kind: "field"`).

## 4. Mimari

Mevcut kalıplar: `google-merchant` (ürün senkronu, hash, son çalışma), `integration-credentials` (adr/0027, adr/0061 §4.4), `lib/clients` (zaman aşımı, yeniden deneme, `Retry-After`, devre kesici, redaksiyon, `xml.ts`/`soap-fault.ts`), `webhook-events`, `async-job`, `packages/testing/src/*`.

**Katmanlar:**
- `lib/marketplaces/adapter.ts` + `types.ts`: kanaldan bağımsız sözleşme, **S1'de Trendyol ve N11'in okuma yarısıyla birlikte** dondurulur (standart §2). "Peşin soyutlama yok" ilkesi bırakıldı (adr/0092 §1).
- `lib/marketplaces/<kanal>/`: istemci, eşleme, durum çevirisi; saf, birim testli.
- `modules/marketplace`: tablolar standart §4'te (tek kaynak; burada tekrar edilmez).
- `workflows/marketplace/*`, `jobs/marketplace-*`, `api/admin/marketplaces/:channel/*` (ince), `api/hooks/marketplaces/:channel/:token`.

**Sipariş kaynağı.** Her pazaryeri bir Medusa sales channel'dır. Siparişin açılma yolu ve tutar kuralı adr/0092 §2'de: `createOrderWorkflow` + açık rezervasyon; sepet yolu (`workflows/payment-links/open-cart.ts`) **kullanılmaz** (katalog fiyatı, promosyon ve sepet denetimleriyle çalışır, pazaryeri tutarını yazamaz).

**KVKK.** Alıcı verisi kuralı adr/0092 §5 ve `docs/kvkk-envanter.md` "pazaryeri alıcısı" satırında. Ham API yanıtı loglanmaz.

**SEO ve arama.** Vitrin SEO'su etkilenmez; pazaryerine giden açıklama vitrinle aynıysa advisor notu (docs/14). Ürünü pazaryeri sales channel'ına eklemenin vitrin araması, SEO ve feed sorgularına etkisi T-P3'te denetlenir (`workflows/search/source.ts`, Google Merchant feed'i): pazaryeri kanalı vitrin kanalı sayılmamalı.

## 5. Eşitleme yönleri ve çakışma kuralları

| Veri | Yön | Kural |
|---|---|---|
| Ürün içeriği (ad, açıklama, görsel, özellik) | Biz → pazaryeri | **Kendiliğinden gitmez.** İçerik değişince `content_dirty_at` dolar, rozet "değişiklik var" olur; mağaza "gönder" der (toplu da). Onaylı ilan içerik güncellemesiyle yeniden onaya düşebilir **(D, T-P3)**; görsel URL'si değişti diye (CDN, yeniden boyut) gönderim tetiklenmez, hash dosya kimliğinden. |
| Stok | Biz → pazaryeri | Otomatik. Tek kaynak bizim envanter. Gönderilen `min(maxStock, max(0, satılabilir − stock_buffer))`; satılabilir = kanala bağlı lokasyonlar − rezerve. |
| Fiyat | Biz → pazaryeri | Otomatik. `satış = yuvarla(temel × (1 + %/100) + sabit)`; temel TRY fiyatı; indirimli fiyat (adr/0086) varsa `listPrice`/`salePrice`. Varyant `price_override` kuralı ezer. TRY fiyatı yoksa `no_try_price`. |
| Sipariş | Pazaryeri → biz | Pazaryeri kaynaktır; bizden durum geri bildirilir. |
| İptal | Pazaryeri → biz | İptal edilen satır/paket bizde iptal edilir, rezervasyon bırakılır. Toplama başladıysa `order_cancelled_after_pick`. |
| İade | Pazaryeri → biz, karar biz → pazaryeri | Onay bizden gider; stok iadesi bizim iade akışımızla. |

**Önce sipariş çek, sonra stok gönder** (inceleme #2). Poll aralığında (5–10 dk; N11'de yalnız poll) pazaryerinin kendi düşümünü envanterimiz bilmez; arada giden stok, satılmış adedi geri yükler. Kural: stok-fiyat işi kanal kilidi (`marketplace:<channel>:<market>:stock`) altında **önce o kanalın sipariş çekmesini** (kısa pencere) koşar, sonra gönderir; sipariş çekme başarısızsa o tur stok gönderilmez. Trendyol'un `Awaiting` paketleri okunabiliyorsa **siparişsiz rezervasyon** olarak tutulur (paket `Created` olunca siparişe bağlanır, iptal olunca bırakılır) **(D, T-P5)**. Bu yüzden T-P5 (sipariş) T-P4'ten (stok) önce ya da aynı PR'da birleşir.

**Yerine getirme kuralları (MVP)** (inceleme #8):
- **Kısmi gönderim yok.** Pazaryeri siparişinde paketin bir kısmını kargoya veren fulfillment workflow'da reddedilir; ya tam paket gider ya satır "tedarik edilemedi" olur.
- **Tedarik edilemedi** satır ve adet bazlıdır (`cancelLines`); panel onaydan önce "pazaryeri bu iptal için satıcı puanı/ceza uygulayabilir" uyarısını gösterir.
- **Picking** sipariş panelde "hazırlanıyor"a alınınca ya da etiket/fatura adımı başlayınca (hangisi önceyse) bir kez gönderilir; kendiliğinden içe alırken gönderilmez.
- **Etiket/fatura sonrası iptal:** pazaryeri iptali gelirse bizde sipariş iptal edilir, rezervasyon bırakılır; bizim e-faturamız kesildiyse iptal/iade belgesi mevcut einvoice akışıyla (`einvoice-cancel`), anlaşmalı etiket pazaryerinde kendiliğinden düşer, kendi taşıyıcı gönderisi kargo modülünde iptal edilir; hepsi `order_cancelled_after_pick` bildirimiyle.

**Durum çeviri tablosu** (Trendyol; N11'inki N'de aynı biçimde eklenir):

| Trendyol paket durumu | Bizde | Not |
|---|---|---|
| Awaiting | siparişsiz rezervasyon | (D, T-P5) |
| Created | sipariş açık | içe alma burada |
| Picking | hazırlanıyor | bizden gider |
| Invoiced | faturalandı | bizden gider (fatura no) |
| Shipped | kargoda | takip no ile |
| AtCollectionPoint | kargoda (teslim noktasında) | bilgi |
| Delivered | teslim edildi | |
| UnDelivered | teslim edilemedi | iade beklenir, bildirim |
| Returned | iade döndü | iade akışına bağlanır |
| Cancelled | iptal | rezervasyon bırakılır |
| UnSupplied | tedarik edilemedi (bizden) | satır/adet bazlı |
| UnPacked | paket bölündü | `superseded_by`, aynı sipariş |

**Yarış durumları:** her iş kanal × tür kilidi alır (§7); gönderilen stok her seferinde envanterden yeniden okunur; 15 dk tekrar hatası `already_sent` sayılır; aynı anda iki kanalda son ürünün satılması fazla satış yoluna düşer (§6).

## 6. Workflow'lar ve telafi

| Workflow | Adımlar | Telafi |
|---|---|---|
| `connectMarketplaceWorkflow` | TRY fiyatı/TR bölgesi kontrolü → sırrı kaydet → sağlık → `bound_instance` yaz → sales channel'ı yoksa aç **ve stok lokasyonlarına bağla** → webhook kaydı | Webhook kaydı başarısızsa sales channel, lokasyon bağı ve sırlar geri alınır; webhook yaratıldıysa silinir. |
| `pushListingsWorkflow` | Eşleme tam mı → payload (`op`) → gönder → `gönderiliyor` + `submit_ref` | Gönderim reddedilirse `hata`. Uzaktaki geri alma yok; ilan stok 0'la kapatılır. |
| `reconcileListingsWorkflow` | `readListings` → onay/ret/satıştan kalkma/stok-fiyat sapması → durum, sorun, bildirim | Yalnız bizde yazar; telafi gerekmez. |
| `syncStockPriceWorkflow` | Kilit → kanalın sipariş çekmesi → değişenleri hash ile seç → 1000'lik paketler → gönder → hash | İdempotent; hash yalnız kalem başarılıysa yazılır. |
| `importMarketplaceOrderWorkflow` | `marketplace_order` satırını kilitle (uzak sipariş no) → satırları `marketplace_listing.remote_key` ile eşle → `createOrderWorkflow` (pazaryeri tutarı, satır düzeltmeleri) → **açık rezervasyon adımı** (stok yetmezse sipariş yine açılır, eksik `ORDER_STOCK_SHORT` ile işaretlenir, `oversold`) → yakalanmış manuel ödeme kaydı → paket/satır tablolarını bağla → toplam kontrolü | Bağlama başarısızsa sipariş iptal, rezervasyon bırakılır. Eşleşmeyen SKU'da sipariş açılmaz, "elle eşle"de bekler (`unmatched_sku`). Toplam kuruşu kuruşuna tutmazsa sipariş açılır, `state_conflict` sorunu düşer. |
| `applyPackageChangeWorkflow` | Bölünme/kısmi iptal/durum değişimi → paket satırı (`superseded_by`), satır adetleri, rezervasyon | Yeni sipariş açmaz; sipariş başına kilit. |
| `pushPackageStatusWorkflow` | `acknowledge` / `markInvoiced` / `sendInvoice` / `setTracking` | Pazaryeri çağrısı son adımdır; başarısızsa kuyrukta kalır. `state_conflict`'te paket yeniden okunur. |
| `syncClaimsWorkflow` / `approveClaimWorkflow` | Çek → `return-requests` + `claim_new`; onay → pazaryeri → bizde iade kabul | Pazaryeri onayı reddederse bizdeki kabul geri alınır. |

**Fazla satış** (inceleme #3). Satış pazaryerinde olmuştur; reddetmek siparişi kaybettirir. Rezervasyon stok yetmediği için reddedilirse **(D, T-P5: Medusa'nın `allow_backorder` davranışı)** sipariş yine açılır, eksik adet mevcut `ORDER_STOCK_SHORT` işaretiyle (`workflows/payments/stock-short-mark.ts`) yazılır, `marketplaces.oversold` anında gider; mağaza tedarik eder ya da "tedarik edilemedi" der.

**T-P7a doğrulamaları (Medusa 2.22 kaynağı, 2026-12-04).** `createOrderFulfillmentWorkflow` paketi siparişin kargo seçeneğiyle yapar (`input.shipping_option_id ?? order.shipping_methods[0].shipping_option_id`); seçenek yoksa kimliksiz sorgu çalışır ve rastgele bir seçenek gelebilirdi. Bu yüzden içe alma her pazaryeri siparişine tek kargo yöntemi satırı ekler (`workflows/marketplace/orders-shipping.ts`): adı "<Kanal> kargo", tutarı 0 (alıcının kargo ödemesi pazaryerinindir; siparişin tahsilatı satırların toplamıdır, §2), seçeneği mağazanın sistem seçeneği "Pazaryeri kargosu" (manual sağlayıcı, varsayılan deponun Türkiye bölgesi ve varsayılan profil, `enabled_in_store=false`, tip kodu `marketplace`; ilk ihtiyaçta açılır, panel listesinde ve vitrinde görünmez). Seçenek açılamazsa (depo/profil eksik) sipariş yine açılır, `state_conflict` sorunu düşer; yöntemsiz pazaryeri siparişi (T-P7a'dan önce içe alınmışlar dahil) "Kargoya ver"de sistem seçeneğiyle paketlenir (seçenek kimliği Medusa'nın paketleme girdisine verilir, sipariş değişmez); sistem seçeneği de açılamıyorsa 409 `marketplaces.ship_no_method` (sessiz paket yok). Medusa'nın kendi `POST /admin/orders/:id/fulfillments` ucu pazaryeri siparişinde kapalıdır (409). Panel: sipariş ekranında "Pazaryeri paketi" kartı (durum, bekleyen adım, son hata, "Hazırlamaya başla", fatura numarası), kargo penceresinde adet düzenleme kapalı, kanal ayarında "Kargo yöntemi" (kanalın desteklemediği yol kapalı ve açıklamalı). **F16'da gerçek hesapla doğrulanacaklar:** `PUT shipment-packages/{id}` (Picking/Invoiced) yanıt gövdesi ve hata biçimi; `update-tracking-number`'ın taşıyıcı kodu istemediği; anlaşmalı kargo etiketi (`common-label` POST+GET) gövdesi ve ZPL biçimi; şubenin bizim çizdiğimiz PDF etiketi kabul edip etmediği; `package_write` oran grubunun gerçek sınırı; sistem seçeneğinin depo ile pazaryeri satış kanalının depoları farklıysa rezervasyonun doğru depodan düşmesi (bugün varsayılan depo).

**T-P8 satıcı iptali ve iadeler (2026-12-06).** **Satıcı iptali ("Tedarik edilemedi"):** `POST /admin/orders/:id/marketplace-packages/cancel` (paket, bütün satırlar, `SELLER_CANCEL_REASONS` nedeni) isteği pakete yazar (`cancel_request`, yalnız boşsa; ikincisi 409 `marketplaces.cancel_pending`; faturalı ya da Picking sonrası 400 `marketplaces.cancel_not_allowed`). İstek panelde pazaryerine gitmez: 2 dakikalık gönderim işi önce paketi uzaktan okur, yalnız hâlâ canlı satırları `unsupplied` ile iptal eder (çift iptal yok), sonra siparişi yeniden okur ve O6 akışı Medusa siparişini indirir ya da iptal eder. 5 deneme ya da ret → istek bırakılır, sorun düşer. Compensation yoktur: pazaryerinde iptal geri alınamaz; adım önce okuyup sonra yazdığı için tekrarı güvenlidir. **İadeler (claims):** `marketplace_claim` tablosu; 5 dakikalık `marketplace-claims` işi (kanal kilidi `claims`, duraklatmada ve askıda da koşar) pencereyle yeni/değişen talepleri ve açık satırları kimlikle okur, mağazanın kararlarını gönderir, onaylananı bizim iade kaydımıza (adr/0032) yazar: talep (not `marketplace-claim:<id>`) → onay → teslim alma (mağaza "stoka al" dediyse stok, yoksa Medusa'nın hasarlı kabulü) → iade; para sistem sağlayıcısında yazılır, hareket etmez (iadeyi pazaryeri öder). Her adım durumu okuyarak sürer, tekrar ikinci iade açmaz. Pazaryerinin kendisinin kabul ettiği (`autoAccepted`) talep stoka alınmaz. Panel kararı `POST /admin/marketplaces/:channel/claims/:id/decide` (onay: `restock`; ret: pazaryerinin neden kodu `GET …/claims/reasons` + açıklama), yalnız `waiting` iken (koşullu güncelleme; değilse 409 `marketplaces.claim_not_waiting`); izin operations. Liste `GET /admin/marketplaces/:channel/claims`; salt okur üye alıcı notunu görmez. 48 saat kuralı: bekleyen talebe son 12 saatte bir kez zil (`claim_deadline`); yeni talep `claim_new`. `subscribers/return-messages.ts` pazaryeri siparişini atlar (alıcı bizim müşterimiz değil). Panel (İadeler sekmesi, "Tedarik edilemedi" eylemi) ayrı PR. **Sonra:** kısmi adet iptali, ret dosyası (bugün dosyasız ret), otomatik kabul edileni elle stoka alma. **F16'da gerçek hesapla doğrulanacaklar:** claims listesinin tarih filtresinin (`startDate`/`endDate`) talep tarihine mi son değişime mi baktığı; neden kodu alanı (`customerClaimItemReason`) ve eşlemesi; `unsupplied` neden kimlikleri (`reasonId`) ve kısmi satırda paketin bölünüp bölünmediği; dosyasız `issue` (ret) kabulü ve `claim-issue-reasons` listesi; onay/ret çağrısının paket kimliği yerine talep kimliği istediği; 48 saatin talep tarihinden mi `WaitingInAction`'a geçişten mi sayıldığı.

**T-P7b doğrulamaları (Medusa 2.22 kaynağı, 2026-12-05).** Fatura iki yoldan biridir, kanal ayarı `invoice_by`: `external` (varsayılan; mağaza dışarıda keser, sipariş ekranından numara, ardından isterse PDF yükler, PDF pazaryerine dosya olarak gider) ya da `ours` (bizim e-fatura modülümüz paket toplanınca keser; numara Invoiced olarak, belge `invoice_delivery`'ye göre kalıcı link ya da PDF dosyası olarak gider). Yurt dışı sipariş (TRY dışı ya da TR dışı teslimat) ayardan bağımsız dışarıda kesilir. Varsayılan `external`: `ours` olsaydı saatlik e-fatura taraması eski pazaryeri siparişlerini habersiz faturalardı. Bizim modda elle numara 409 `marketplaces.invoice_is_ours` (çift fatura). Bizim fatura paket toplanana dek kuyruğa girmez (`marketplaceInvoiceWaits`): kısmi iptalde sipariş düzenlemesi faturadan önce kalır, çünkü faturalı sipariş düzenlenemez (adr/0033 §8). Kalıcı link `/marketplace-invoices/<fatura>.<HMAC>` (`PII_HASH_KEY`, oturumsuz, tahmin edilemez, yalnız `BACKEND_URL` https ise; iptal ya da silinmiş fatura boş döner, oran sınırı webhook profili). **O6:** pazaryerinde bir satır iptal edilip paket gitmeye devam ederse Medusa siparişi bizim düzenleme akışımızla (`editOrder`, referans hash'iyle tekrar güvenli) kalan adede indirilir; fark sistem sağlayıcısında iade olarak yazılır (para hareketi yok, iadeyi pazaryeri yapar). Paketlenmiş/faturalı sipariş düzenlenemezse `order_cancelled_after_pick` sorunu düşer. **D6:** pazaryeri alıcısının müşteri kaydı yok; `POST /admin/marketplace-buyers/search` (telefonun son 10 hanesi ya da ad + bizim/pazaryerinin sipariş no; ad maskeli döner; önce hassas okuma olarak denetim kaydı) ve `POST /admin/marketplace-buyers/erase` (sahip/yönetici, yeniden kimlik doğrulama, 1–20 sipariş; gönderilmemiş paket varken 409 `legal.erasure_marketplace_open`) siparişi müşteri silmesiyle aynı biçimde anonimleştirir, fatura kalır. Telefon araması ham SQL'dir (rakam dışını atıp son 10 haneyi karşılaştırmak Query ile yapılamaz); `order.shipping_address_id`/`billing_address_id` ve `order_address.phone` sütunları Medusa 2.22 order modülünün migration'larıyla doğrulandı. KVKK talep kaydı (`privacy_request`) açılmaz: `customer_id` zorunlu, legal migration gerekirdi; iz denetim kaydıdır (açık kalan). Panel (fatura kartı, PDF yükleme, KVKK ekranında pazaryeri alıcısı) ayrı PR. **F16'da gerçek hesapla doğrulanacaklar:** `seller-invoice-links` gövdesi (`invoiceLink`, `shipmentPackageId`, `invoiceDateTime` epoch ms, `invoiceNumber`) ve `seller-invoice-file` multipart alan adları (`file` + aynı üçü); zaten faturası olan pakette 409; Trendyol'un linki oturumsuz açtığı ve bizim biçimi kabul ettiği; kurumsal alıcı (VKN, vergi dairesi) ve fatura matrahı alanı (bu PR'da yok).

**T-P5 doğrulamaları (Medusa 2.22 kaynağı, 2026-12-03).** `createOrderWorkflow` (1) e-postayla misafir `customer` bulur ya da açar, (2) stok yetmezse siparişi reddeder (`confirmVariantInventoryWorkflow`), (3) vergi satırlarını ve promosyonları yeniden hesaplar, (4) rezervasyon yapmaz. Bu yüzden içe alma `createOrdersStep` (Medusa'nın kendi adımı) + açık rezervasyon adımıyla yapılır (`workflows/marketplace/orders-workflow.ts`): e-posta ve müşteri yazılmaz; tutar pazaryerinden olduğu gibi (KDV dahil, iki indirim ayrı satır düzeltmesi); rezervasyon `allow_backorder: true` ile açılır (envanter modülü bu bayrakta "stok yetmiyor" denetimini atlar), eksik adet `ORDER_STOCK_SHORT`; ödeme sistem sağlayıcısıyla yakalanmış kayıt; sonra `order.placed` (abone izin tablosu `lib/marketplaces/subscriber-policy.ts`). `Awaiting` paket siparişsiz rezervasyondur. Trendyol listesinde `Awaiting`'in görünmesi ve son değişime göre süzme F16'da gerçek hesapla doğrulanır. **F16'da ayrıca (PR #644 incelemesi D2):** Trendyol satırındaki `discount` ve `tyDiscount` birim payı mı satır toplamı mı; ödeme bugün satırlarımızın toplamıyla kaydedilir, pazaryeri toplamı farklıysa `state_conflict` düşer. Alan satır toplamıysa eşleyici adetle çarpmayı bırakır.

**T-P4 doğrulamaları (2026-12-03).** Stok-fiyat işi (`jobs/marketplace-stock-price.ts`, her dakika vadesi gelen kanal) önce kanalın siparişlerini çeker (sipariş kilidiyle, en çok 30 sn bekler), sonra değişen satırları hash ile seçip `POST inventory/sellers/{id}/products/price-and-inventory` ile 1000'lik paketlerde gönderir; hash çağrıdan sonra yazılır, reddedilen satırın hash'i paket sonucu okunurken (`stock-batches.ts`, 4 saat) silinir. Fiyat: kural (yüzde, sabit, yukarı yuvarlama none/whole/x90/x99) + ilan bazında ezme; stok: satılabilir − tampon. Fiyat geçmişi `marketplace_price_history`; 01.07.2026 sonrası 10 günlük referansı aşan indirim `price_reference_capped` sorunu (sessiz kayıt). Duraklatmada hiçbir şey gitmez; `paused_zero`/askıda bir kez 0 gider. **F16'da gerçek hesapla doğrulanacaklar:** `listPrice`/`salePrice` alanlarının anlamı (liste fiyatı mı, üstü çizili mi); 15 dakika içinde aynı değeri tekrar gönderme hatasının gerçek biçimi (bugün `already_sent` sayılıyor); stok paketinin sonucunun `batch-requests` ucundan okunma biçimi. Medusa `getVariantAvailability` Context7 ile doğrulanamadı; repodaki mevcut kullanıma dayanır.

## 7. İşler, kilit, oran sınırı, yeniden deneme

**Zamanlanmış işler** (her biri `marketplace:<channel>:<market>:<kind>` Redis kilidi alır, `CATALOG_LOCK` kalıbı; Medusa'nın aynı işi üst üste çalıştırmayacağına güvenilmez **(D, S1)**):
- `marketplace-orders-poll`: 5–10 dk. Kanal `paused`/`paused_zero`/`suspended_plan` iken de **sürer** (§9); yalnız `suspended_auth`'ta 30 dk'lık sağlık denemesine bağlanır.
- `marketplace-stock-price`: 2–5 dk + stok/fiyat olayıyla erkene çekilir; önce sipariş çekmesi (§5).
- `marketplace-batches`: 2 dk; batch sonucu 4 saat görülür.
- `marketplace-listings-reconcile` (inceleme #5): `onayda` olanlar 15–30 dk, tümü gecelik. 4 saati kaçan batch, pazaryerinde reddedilen ya da satıştan kaldırılan ilan, elle değiştirilmiş stok/fiyat buradan çözülür. Stok/fiyat sapması bir sonraki gönderimde düzeltilir (hash sıfırlanır); içerik sapması yalnız rozet.
- `marketplace-claims`: 30 dk. `marketplace-catalog-refresh`: haftalık (+ `mapping_incomplete`).
- `marketplace-health`: 30 dk; sağlık, webhook durumu (pasifse yeniden kayıt + `webhook_inactive`), eşitleme yaşı.

**Oran sınırı ve devre kesici:** Redis kovası ve grup başına kesici (standart §2). Pazaryeri çağrısı worker'da; panel düğmesi `async-job` açar.

**Yeniden deneme:** `lib/clients/retry.ts` (429/5xx, `Retry-After`). Kalıcı 4xx yeniden denenmez, `marketplace_issue`'ya yazılır. 401/403 eşiği standart §3'te.

**Webhook ucu.** `POST /hooks/marketplaces/:channel/:token`; `x-api-key` sunucunun ürettiği, zarfla saklanan anahtarla sabit zamanlı karşılaştırılır; `webhook` hız profili ve `webhook-events` tekrar tanıma. Gövde yalnız ipucudur. Doğru anahtarla gelen istek kanal durumundan bağımsız **200** alır (aksi hâlde Trendyol webhook'u pasife alır); işlenip işlenmeyeceğine §9 karar verir.

## 8. Sırlar

- `integration-credentials`'a kanal başına sağlayıcı (`trendyol`, `n11`). Sırlar zarfla mühürlenir; log ve hata metnine girmez (`safe-log.ts`). Panelde bir kez girilir, maskeli; yanlış anahtar alan bazında reddedilir (`account-check.ts`).
- `TRENDYOL_BASE_URL` / `N11_BASE_URL` yalnız geliştirmede değiştirilebilir. Giden istekler `lib/clients` üzerinden.
- **Kopya instance koruması:** `bound_instance` (adr/0092 §10).

## 9. Bayrak, duraklatma, askı

- **Bayrak adları kanal başınadır:** `marketplaces.trendyol` (kodda var), `marketplaces.n11` (S1). `owner: platform`, plana bağlı (Büyüme). Ortak çekirdeğin ayrı bayrağı yoktur; kanallardan biri açıksa menü görünür.
- **Kanal durumları** (`marketplace_channel.state`):

| Durum | Kim | İlan/stok gönderimi | Sipariş çekme, paket bildirimi | Webhook |
|---|---|---|---|---|
| `active` | — | ✅ | ✅ | işlenir |
| `paused` | mağaza "duraklat" | ❌ | ✅ | işlenir |
| `paused_zero` | mağaza "duraklat ve 0'la" | bir kez stok 0, sonra ❌ | ✅ | işlenir |
| `suspended_plan` | bayrak kapandı / paket askısı | bir kez stok 0, sonra ❌ | ✅ **30 gün** (açık siparişler teslim edilsin), sonra durur | 200, 30 gün işlenir |
| `suspended_auth` | 401/403 eşiği | ❌ | 30 dk'da bir sağlık denemesi | 200, kuyrukta |

- **Geri açılış:** kanal `active`'e dönünce sipariş çekme son başarılı pencere sonundan geri doldurur; aradaki süre pazaryeri sınırını (Trendyol 1 ay, N11 15 gün) aşıyorsa `import_gap` sorunu ve bildirimi; sağlık çağrısı webhook'u okur, pasifse yeniden kaydeder; stok 0'lanmışsa ilk turda gerçek stok gider.
- Kaldırma her durumda açıktır; saklı hesap silinmeden kullanılmaz. Sektöre özel kod yazılmaz.

## 10. Panel (sade)

Kalıp standart §3'te (beş sekme, rozetler, Sorunlar). Trendyol'a özgü: bağlantı formu (anahtar, secret, satıcı no), kargo kartında `fulfillment_mode`'a göre "Trendyol etiketi" ya da bizim taşıyıcı. Siparişler ve iadeler mevcut ekranlarda kanal rozetiyle; pazaryeri siparişinde "kısmi gönder" düğmesi gizlenir, "tedarik edilemedi" ceza uyarılıdır. Bütün metinler i18n; Vazgeç kırmızı.

## 11. Testler

- **Sahte Trendyol** (`pnpm dev:trendyol`): kategori/özellik, ürün V2 + batch, ilan okuma (onay/ret/satıştan kalkma), stok-fiyat (15 dk tekrar, 429), v2 orders (sayfalama, 2 hafta, `truncated`), paket bölme ve kısmi iptal, paket güncelleme sırası, fatura linki 409, claims, webhook gönderici + pasife düşme. **Sahte N11** iskeleti S1'de.
- **Birim:** ürün → payload, sipariş → Medusa girdisi (toplam, satır düzeltmeleri, komisyon), fiyat kuralı, tampon, hash, durum çeviri tablosu, 401 eşiği.
- **HTTP entegrasyon:** bağlan/yanlış anahtar/TRY yok; ilan gönder → uzlaştırma; "önce sipariş sonra stok"; webhook + poll + bölünen paket = tek sipariş; fazla satış → sipariş açık + `ORDER_STOCK_SHORT`; pazaryeri siparişinde alıcıya e-posta/SMS/dönüşüm gitmez, müşteri kaydı açılmaz; iptal → rezervasyon bırakılır; iade onayı; askıda sipariş çekme sürer; kopya instance'ta iş durur.
- **Sözleşme testi:** standart §5.
- **Güvenlik:** S1, T-P5, T-P6, T-P7c, T-P8 ve N'de `security-reviewer` zorunlu.

## 12. PR sırası

Biten: P0 (adr/0092), P1 (Trendyol istemcisi, PR #633), P2 (kategori ve eşleme, PR #635; #9–#11, #23–#25 orada kapanır).

| PR | İçerik | Güvenlik incelemesi |
|---|---|---|
| S0 | Bu belge, standart, adr/0092 güncellemesi, KVKK satırı (PR #636) | — |
| S1 | N11 ön incelemesi (yarım gün) + ortak çekirdek (standart §6) + N11 salt-okuma yarısı | Evet |
| T-P3 | İlanlar + `marketplace-listings-reconcile` + marka eşleme + kategori ezmesi + ortak panel sekmeleri + arama/SEO/feed denetimi | Hayır |
| T-P5 | Sipariş içe alma: tablolar, `createOrderWorkflow` yolu, açık rezervasyon, fazla satış, abone izin tablosu, KVKK kodu | Evet |
| T-P4 | Stok-fiyat, fiyat kuralı, tampon; **T-P5 ile aynı PR ya da hemen ardından** ("önce sipariş çek, sonra stok gönder") | Hayır (para hesabı testli) |
| T-P6 | Webhook ucu, kayıt, pasif kontrolü | Evet |
| T-P7a | Paket durumu: çeviri tablosu, Picking, kısmi gönderim reddi | Hayır |
| T-P7b | Fatura: numara + link (kalıcı, oturumsuz link doğrulaması), kurumsal alıcı | Hayır |
| T-P7c | Kargo: anlaşmalı etiket / kendi taşıyıcı + taşıyıcı kod tablosu | Evet |
| T-P8 | İptal, tedarik edilemedi (satır/adet), iadeler | Evet |
| N | N11 kalan: ilan, stok-fiyat, paket, kargo, SOAP (fatura, iade, soru) | Evet |

Süre: Trendyol T-P3–T-P8 ~18–22, N11 kalan ~8–10 iş günü (standart §6). Gerçek hesapla deneme F16 düzeninde.

## 13. Kararlar (2026-12-01)

1. **Bağlantı:** önce her mağaza kendi anahtarıyla ("<sellerId> - SelfIntegration"). Resmi entegratör kaydı sonra; User-Agent ayardan okunur.
2. **Paket:** Büyüme paketi (satış sitesinde "Yakında").
3. **Kargo:** ikisi de: Trendyol anlaşmalı kargo (varsayılan) ve mağazanın kendi taşıyıcısı (takip no Trendyol'a). N11'de kendi taşıyıcı yolu S1 ön incelemesine bağlı.
4. **Fatura:** ikisi de: bizim e-fatura modülünden kes + link gönder (varsayılan, bağlıysa) ya da dışarıda kes (yalnız durum).
5. **Stok tamponu:** ayar, varsayılan 0.
6. **Kategori kısıtı:** sektöre özel kod yok; pazaryerinin ret/ek belge metni aynen gösterilir; mevcut ilan varsa önce eşleme.
7. **Sıra:** §12; ADR 0092.

Hiçbir anahtar ya da secret belgeye, koda, loga ya da sohbete yazılmaz; yalnızca panelden girilir.

## 14. Pazaryerinden ürün çekme (2026-12-03, adr/0092 Ek 2026-12-03)

Satıcı Trendyol ya da N11'de satıyor, bizim kataloğumuz boş ya da eksik: ürünler kataloğa alınır, pazaryerindeki ilanlar **yeniden listelenmeden** bağlanır. Trendyol ve N11 aynı altyapıyı kullanır (adaptörün `readRemoteProducts` okuması, gerisi ortak).

**Akış (üç adım):**
1. **Tara** (`POST /admin/marketplaces/:channel/imports`): arka plan işi (`marketplaces.import`, `phase: scan`) bütün ürünleri sayfa sayfa okur (en çok 50.000 varyant; fazlası "eksik okundu" der), grup anahtarıyla (Trendyol `productMainId`; N11 `productMainId`, yoksa stok kodu) toplar, kataloğumuzla karşılaştırır ve kalemleri yazar. Kataloğa hiçbir şey yazılmaz.
2. **İncele:** satıcı kalemleri süzer, toplu karar verir (aktar / bağla / atla; çakışmayı hedef ürün seçerek çözer).
3. **Aktar** (`POST .../:run_id/start`): seçili kalemler sırayla işlenir; bitince Sorunlar sekmesine kalem başına kayıt ve tek zil bildirimi.

Kanal başına tek etkin koşu (`queued|scanning|importing`; kanalın `imports` kilidi + kısmi tekil indeks). Panel sözleşmesi uçları, tipleri ve hata anahtarlarını tanımlar.

**Eşleme kuralları** (`lib/marketplaces/import/matching.ts`, saf):
- Uzak varyant önce kanaldaki ilan anahtarıyla (zaten bağlı mı), sonra **barkodla** (bizde ean/barcode/upc), sonra **stok kodu = SKU** ile aranır. Kodlar boşluksuz, **harf büyüklüğüne bakılmadan** karşılaştırılır (veritabanında da: `upper(btrim(…))`; "AbC-1" ile "abc-1" aynı koddur, ikinci ürün açılmaz). Katalog içe aktarmanın SKU denetimi de aynı kuralla arar.
- Hiçbiri eşleşmezse **yeni ürün** (`create/no_match`); hepsi tek ürünümüze eşleşirse **bağla** (`link/all_matched`); hepsi bağlıysa **atla** (`already_linked`); arşivdekiler atlanır (`remote_archived`, satıcı aktar diyebilir).
- **Çakışma** (satıcı karar verir, kendiliğinden bağlanmaz): kısmi eşleşme, varyantların farklı ürünlerimize düşmesi, aynı barkodun pazaryerinde tekrarı, kodsuz varyant, SKU'muzun başka barkod taşıması (`sku_taken`), geçersiz fiyat/adet/başlık.
- **Ürünler arası bağ asla kendiliğinden kurulmaz.** Satıcı hedef ürün seçince varyantlar o ürün içinde barkod → SKU → seçenek değerleriyle eşlenir; kodu başka ürünümüze denk gelen uzak varyant bağlanmaz (`variant_unmatched` uyarısı). Tek varyantlı iki ürün doğrudan eşlenir.
- Bizimkiyle eşleşmiş bir barkod/SKU yeni ürüne hiçbir durumda yazılmaz (çakışmada "yine de yeni ürün aç", bağla/atla kararlı kalemde "aktar"): yeni üründe boş kalır (`codes_dropped`); başka ürünün SKU'su da yazılmaz.

**Yeni ürün** katalog içe aktarmanın kendi yolu ile açılır (SheetProduct → plan → `importProductWorkflow`); ilanlar aynı workflow'da benimsenir (telafi: ürün ve ilan satırları birlikte geri alınır). Marka ve kategori adla bulunur ya da açılır, kanal eşlemesine yazılır. İçe aktarmanın açtığı kategori yalnız `publish` açıkken **etkin** açılır; taslak ürünlerle açılan kategori kapalı kalır (vitrinde boş etkin sayfa olmasın) ve `metadata.marketplace_import` ile işaretlenir, sonraki aktarmalar onu yeniden kullanır. Satıcı ürünleri yayımlayınca kategoriyi Kategoriler ekranından etkinleştirir. Handle başlıktan, doluysa grup anahtarıyla. KDV oranı mağazanın oranlarında yoksa varsayılan. Görseller ürün açıldıktan sonra migration indiricisiyle (SSRF kuralları, boyut ve tür denetimi, EXIF temizliği; en çok 12): reddedilen görsel uyarıdır, ürünü düşürmez. Açıklama HTML'i içerik belgesine çevrilir (etiketler yalnız eşlenir ya da atılır). Özellikler eşleme yokken `metadata.marketplace_attributes`'te durur (şablon eşlemesi sonraki iş). SEO alanları boş kalır; ürün varsayılan **taslak** (kopya içerik).

**Seçenekler** (start gövdesi):
| Alan | Varsayılan | Anlamı |
|---|---|---|
| `publish` | false | Taslak açılır; açıkken bile fiyatı olmayan varyant varsa taslak kalır. Pazaryerinde fiyatı **0** olan varyant fiyatsız sayılır (`price_missing`): ürün taslak kalır, 0 ₺ ürün açılmaz |
| `import_stock` | true | Stok varsayılan depoya yazılır; kapalıysa ya da depo yoksa ilanlar bekler (aşağıdaki stok kuralı) |
| `price_rule` | same | Bizim fiyat = pazaryeri satış fiyatı; `percent` ile ±% (−90…200); `none` fiyatsız |
| `keep_marketplace_prices` | true | Benimsenen ilan pazaryerindeki satış fiyatını sabit fiyat olarak korur (yalnız 1 kuruş ve üstü; 0 fiyat korunmaz); kapalıysa kanalın fiyat kuralı bizim fiyata uygulanır |

**Stok kuralı (ürün kararı, PR #683 güvenlik incelemesi C1/C2).** Benimsenen ilan pazaryerinde satıcının stoğuyla **canlıdır**; bir sonraki stok-fiyat eşitlemesi (2–5 dk) bizim satılabilir stoğumuzu gönderir. Bizde stok yoksa canlı ilan sıfırlanırdı. Bu yüzden:
- **Bağlarken** varyant başına bizim satılabilir stok (kanalın satış kanalında, eşitlemenin okuduğu sayı; tampon düşülmeden) pazaryerindeki adetten **az** ise (0 dahil) o ürünün ilanları **bekletilir** (`draft`; eşitleme göndermez) ve kaleme `stock_mismatch` uyarısı düşer; iki adet de kalemde durur (`variants[].quantity` pazaryeri, `variants[].our_quantity` bizim). Eşit ya da bizde fazlaysa bekletme yok. Stok tutulmayan varyant (`manage_inventory` kapalı) stok göndermez, bekletmez.
- **Yeni üründe** stok kanalın sattığı depoya yazılmadıysa (`import_stock` kapalı, mağazada depo yok ya da varsayılan depo kanala bağlı değil) ilanlar aynı şekilde bekler (`stock_mismatch`, bizim adet 0).
- **Satıcı karar verir** (`POST …/imports/:run_id/stock`, `{ item_ids, use }`): `marketplace` pazaryerindeki adedi kanalın sattığı depoya **satılabilir** adet olarak yazar (depodaki rezervasyon üstüne eklenir: `stocked = pazaryeri adedi + reserved`; seviye yoksa pazaryeri adediyle açılır; adet okuyucuların sınırıyla, 1.000.000, kırpılır; depo: mağazanın varsayılan deposu kanala bağlıysa o, değilse kanalın ilk deposu; depo yoksa 409 `marketplaces.import_no_location`), sonra ilanlar etkinleşir; `ours` ilanları olduğu gibi etkinleştirir (bizim stok, 0 ise 0 gider: satıcı açıkça onayladı). İkisi de kalem başına, stok yazılırken denetim kaydına yazılır (`marketplaces.import_stock_resolved`), uyarı `stock_resolved` olur. Birden çok envanter kalemli (set) varyantın adedi yazılamaz, kalem bekler (`kept: stock_kit`).
- **Genel emniyet:** içe aktarmayla benimsenen her ilan `zero_guard` taşır. Bu ilana **hiç stok gönderilmemişken** (`last_sent_stock` boş) ve satıcı karar vermemişken 0 stok gönderilmez (`stock-plan.ts` `awaitsFirstStock`; ürün silinmiş/duraklatılmış ilanın 0'ı da dahil). İlk sıfırdan büyük gönderimden ya da satıcının kararından sonra kural kalkar. Satıcının kendi "kanalı durdur ve stoğu sıfırla" komutu (adr/0092 §7) yine sıfırlar.
- **Bekleyen ilana içerik gönderilmez** (doğrulama turu): `draft` + `zero_guard` ilan (`listings-push-checks.ts` `heldByImport`) stok kararından önce "Gönder" ile gönderilemez; gönderilse sonuç okununca `active` olur ve bizim düşük stoğumuz karar verilmeden giderdi. Tek ürünlük gönderim (ve "tekrar dene") hemen 409 `marketplaces.listing_waits_stock_choice` döner; çok ürünlü gönderim bekleyen satırları atlar, özete `held` sayısı yazılır, sorun kaydı açılmaz. Başka hiçbir yol bekleyen ilanı etkinleştirmez: toplu sonuç okuma yalnız `pending_batch` satırları, eşleştirme `statusAfterRead` ile `draft`'ı olduğu gibi bırakır, stok-fiyat eşitlemesi `draft` okumaz, ürün düzenleme/silme abonesi yalnız "değişiklik var" ya da `paused` yazar.
- **Paket askısı kuralı deler (bilerek):** paketin askıya alındığı kanalda (`suspended_plan`, otuz günlük süre) stok 0 bir kez gider; `zero_guard` buna engel olmaz (`awaitsFirstStock` `zero` komutunu dışarıda tutar), satıcının kendi sıfırlaması gibi politika gereğidir.

**Üstü çizili (liste) fiyat kuralı (uçtan uca yürüyüş, 2026-12-03).** Benimsenen ilanın ilk stok-fiyat gönderimi `listPrice = salePrice` gönderiyor, satıcının pazaryerindeki üstü çizili fiyatını kaldırıyordu. Kural:
- `keep_marketplace_prices` açıkken (varsayılan) ilan pazaryerinin satış fiyatını sabit fiyat olarak, liste fiyatı ondan yüksekse ikisini birlikte saklar: ayrı sütun `marketplace_listing.marketplace_prices = { sale, list, adopted_on }` (kuruş + benimseme günü; yalnız içe aktarma yazar, istemciden alınmaz; `price_override` dokunulmadan kalır; `ListingPrice.marketplace_list_price` ve `marketplace_list_days_left` olarak okunur, panelin fiyat penceresinde "liste fiyatı korunuyor, N gün daha" satırı). Liste fiyatı satış fiyatının 10 katından büyükse çift saklanmaz (`list_price_not_kept` uyarısı). Benimsemeden sonraki **10 gün** (`REFERENCE_DAYS`) boyunca ve satış fiyatı değişmedikçe gönderilen `listPrice` saklanan liste fiyatıdır: önceki dönemin fiyat geçmişini bilmediğimiz için pazaryerinin zaten gösterdiği indirimi bu süre kadar koruruz. Süre dolunca ya da satış fiyatı değişince (satıcı ilanın fiyatını değiştirir ya da sabit fiyatı kaldırır) çift kalıcı olarak düşer (log kaydıyla) ve liste fiyatını her ilan gibi kural + 10 gün tavanı belirler (tavan indirimi kısarsa `price_reference_capped` sorunu görünür; sessiz düşme yok).
- Aktarma başlatma (ve kalem yeniden deneme) 24 saatten eski taramayla reddedilir: 409 `marketplaces.import_scan_stale`; panel "Yeniden tara" düğmesi gösterir. Bayat fiyat/stok sabitlenmez.
- Bağlanamamış varyant (pazaryerinde barkod/stok kodu yok) içerik gönderiminde **asla yeni ilan açmaz**: içe aktarılmış üründe (`metadata.marketplace_import`) ve bağlamada pazaryeri grubunda anahtarsız varyant bulunan ürünümüzde (`metadata.marketplace_link_unlinked[kanal]`) o ürünün ilanı olmayan varyantlarına satır açılmaz, `listing_unlinked` sorunu açılır ("pazaryerinde barkod/stok kodu ekleyip yeniden tarayın"). Bilinçli yeni ilan için ayrı, açık bir eylem gerekir (henüz yok).
- Kim hangi sorunu kapatır: içerik gönderimi kendi açtığı `no_try_price` / `inventory_untracked`'i yapı başarılıysa kapatır (`no_try_price` yalnız yeni ilan yapısında denetlendiği için yalnız orada); stok eşitlemesi kendi kodlarını (`no_try_price`, `inventory_untracked`, `price_out_of_range`, `price_reference_capped`) plan sorunsuz döndüğünde ya da ilan stok durumlarından çıktığında kapatır; kimse başkasının sorununa dokunmaz. Kanalın stok eşitlemesi kapalıyken stok sorunları açık kalır, eşitleme açılıp ilk koşu nedeni bulamayınca kapanır.
- `keep_marketplace_prices` kapalıyken satıcı kanalın fiyat kuralının bizim fiyata uygulanmasını seçmiştir: liste fiyatı bizim kuralımız ve kanal geçmişimizle hesaplanır (geçmiş yokken indirim gösterilmez, `listPrice = salePrice`).
- `price_rule` (yüzde / yok) yalnız **bizim ürünümüzün** fiyatını belirler; sabit fiyatlı ilanın gönderimini değiştirmez. `none` ve `keep_marketplace_prices` kapalı: ürünün TL fiyatı yoktur, ilan `no_try_price` sorunuyla bekler ve `zero_guard` nedeniyle hiçbir şey gönderilmez (fiyat da stok da), satıcı fiyat girene kadar.
- Fiyat düşürme ya da 0 stok bu kuraldan doğmaz: gönderilen satış fiyatı pazaryerinin kendi fiyatıdır, liste fiyatı satış fiyatının altına inmez (N11 `max(list, sale)` de korur).

**Dayanıklılık:** kalem sahiplenilerek işlenir (`FOR UPDATE SKIP LOCKED`), en çok 3 deneme (`attempts_exhausted`); ilan anahtarları zaten bağlıysa kalem önceki denemenin ürünüyle tamamlanır (yeniden çalıştırma ikinci ürün açmaz; ilan anahtarı tekil indeksli). İlan anahtarı olmayan kalemde önceki denemenin ürünü ürünün işaretinden (`metadata.marketplace_import`: kanal + grup anahtarı, koşudan bağımsız) bulunur. Kanal anahtarı (Trendyol barkod, N11 stok kodu) olmayan varyantın ilanı bağlanamaz (stok, fiyat, sipariş o anahtarla gider): ürün açılır, kaleme `listing_unlinked` düşer; yeniden taramada grup `skip` / `already_imported` olur. İçe aktarmanın kendi yazımları (görsel, açıklama) ilanı "değişiklik var" yapmaz: son yazımdan sonra ilanlara ürünün içerik özeti taban olarak yazılır (`content_hash = "base:…"`), abone özeti değişmeyen olayı yok sayar. Tarama sayfaları gelirken gruplara katlar (bütün satırları bellekte tutmaz), ürün başına en çok 20 görsel adresi, ağır içerik bütçesi (60 milyon karakter) ve sayfa tavanıyla durur (`truncated`). Kurtarma işi bir koşuyu en çok 3 kez sürdürür; yine sessiz kalırsa koşu `failed` olur (`marketplaces.import_stalled`) ve sorun kaydı açılır. Paketin ürün sınırı başlatırken (403 `marketplaces.import_plan_limit`) ve her yeni üründe denetlenir (`plan_limit`). İptal elindeki üründen sonra durur. Sessiz kalan koşuyu 5 dakikalık kurtarma işi yeni işle sürdürür. Sorunlar sekmesindeki "tekrar dene" hatalı kalemleri koşusuyla yeniden işler.

**Düzeltilen hata:** benimsenen ilan güncellenirken Trendyol `productMainId` bizim ürün kimliğine dönüyordu; artık güncellemede ilanın kayıtlı `remote_group_id`'si gider.

**Yalnız sahte sunucuyla doğrulandı. F16'da gerçek hesapla doğrulanacaklar:**
- Trendyol `filterProducts`: sayfa boyu üst sınırı, `archived` filtresi, alan adları (`productMainId`, `stockCode`, `salePrice`/`listPrice` birimi, `vatRate`, `attributes` içinde beden/renk eksenleri, `images[].url`, `approved/rejected/archived/locked`).
- N11 `ms/product-query`: `barcode`, `description`, `listPrice`, `vatRate`, kategori, görseller, özellikler ve markanın özellik 1 olarak gelmesi; silinmiş SKU'ların okunması.
- Görsel CDN'lerinin indiriciden geçmesi (yönlendirme, boyut, tür).
- Benimsenen ilanda ilk stok-fiyat eşitlemesi: fiyat koruma, `draft` bekletme ve stok kararı (`marketplace`/`ours`) sonrası ilk gönderimin pazaryerinde beklenen sonucu vermesi.

**Sonraki işler (bilinen sınırlar):**
- İlk başarılı stok gönderiminden önce bizim stoğumuz **gerçekten** 0'a düşerse (bağlarken eşit/fazlaydı, sonra satıldı) bu 0 `zero_guard` yüzünden gönderilmez; pazaryerinde satıcının adediyle satış sürer (fazla satış riski). Çözüm adayı: bağlarken okunan adetten sonra bizde gerçek düşüş olduysa 0'ın gönderilmesi.
- Harf büyüklüğüne bakmayan kod aramasının performansı: `upper(btrim(…))` IN listesi yerine `JOIN unnest(...)`.
- `upper` yalnız ASCII için güvenilir: ASCII dışı harfli SKU'larda (ör. "ı/İ") büyük-küçük eşleşmesi kaçabilir.

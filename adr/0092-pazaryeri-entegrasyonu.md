# ADR-0092: Pazaryeri entegrasyonu: ortak çekirdek, sipariş açma yolu ve tutar istisnası, stok tek kaynak, webhook güvenliği

- **Durum:** Önerildi (Oğuzhan, 2026-12-01); bağımsız plan incelemesiyle güncellendi (2026-12-01)
- **Tarih:** 2026-12-01
- **İlgili:** docs/entegrasyonlar/pazaryeri-standardi.md (sözleşme, veri modeli, bildirimler, yol haritası; bağlayıcı); docs/entegrasyonlar/pazaryeri.md (eşitleme kuralları, workflow'lar, işler, PR sırası); adr/0027 ve adr/0061 §4.4 (zarflı sır saklama); adr/0012 (bayraklar, `owner: platform`); docs/04; docs/kvkk-envanter.md; F19 ilk maddesi (docs/03), docs/20 §2.
- **Dayanak:** sahip (2026-12-01): şimdilik Trendyol ve N11, her mağaza kendi anahtarıyla, ortak altyapı (tek veri modeli, tek sorun/bildirim servisi, tek panel kalıbı); iki kargo yolu, iki fatura yolu; stok tamponu ayar, varsayılan 0; Büyüme paketi.

## Bağlam

- Rakipler (ikas, Ticimax, IdeaSoft) pazaryerini tek stok ve kanal bazında rapor ile sunar; bizde yok.
- Trendyol: Basic auth + satıcı no, zorunlu `User-Agent`, grup bazlı oran sınırı, yalnız paket webhook'u (HMAC yok, en az bir kez, başarısızlık sürerse pasife düşer). N11: `appKey`/`appSecret`, REST + SOAP, webhook yok.
- Altın kural 5: fiyat ve tutar istemciden alınmaz, sunucuda hesaplanır.
- Bağımsız plan incelemesi (30 bulgu) sipariş tekilliği, stok ezmesi, abone sızıntısı, kopya instance ve askı davranışında boşluk buldu; bu sürüm onları karara bağlar.

## Karar

1. **Kanal modeli ve ortak çekirdek.** Her pazaryeri bir Medusa **sales channel**'dır; içe alınan sipariş bu kanalla açılır. Kanal ayarları `marketplace_channel`'dadır; sır orada tutulmaz. Kanaldan bağımsız `MarketplaceAdapter` sözleşmesi **şimdi** kurulur (S1) ve Trendyol ile N11'in okuma yarısıyla birlikte dondurulur; önceki "ikinci pazaryeri gelince genelleşir, peşin soyutlama yok" kararı **geri alındı** (sahip kanalları birlikte istedi; tek adaptörden çıkan arayüz ikincide kırılır). Pazaryerine özel olan yalnız adaptör ve sahte sunucudur. Kanal × market başına tek hesap bilinçli sınırdır. Kod sektöre özel yazılmaz.
2. **Sipariş açma yolu ve tutar istisnası.**
   - Yol (T-P5'te doğrulandı, `workflows/marketplace/orders-workflow.ts`): Medusa'nın `createOrdersStep` adımı + **açık rezervasyon adımı** (`allow_backorder`; rafta olmayan adet `ORDER_STOCK_SHORT`) + pazaryerinin tahsil ettiği ödeme **yakalanmış** olarak (sistem sağlayıcısı, `markPaymentCollectionAsPaid`) + `order.placed`. Her adım sonraki başarısız olursa kendini geri alır. `createOrderWorkflow` (core-flows 2.22) uygun değil: e-postadan misafir `customer` bulur/açar (§5), rafın karşılamadığı siparişi reddeder (`confirmVariantInventoryWorkflow`; §11), vergi satırlarını ve promosyonları yeniden hesaplar (pazaryeri tutarı kayar) ve rezervasyon yapmaz. Sepet yolu (`workflows/payment-links/open-cart.ts`) kullanılmaz: katalog fiyatı, promosyon ve sepet denetimleriyle çalışır, pazaryeri tutarını yazamaz.
   - `order.total` **pazaryerinin toplamına kuruşu kuruşuna** eşittir; tutmazsa sipariş açılır, sorun kaydı (`state_conflict`) düşer.
   - İndirim birim fiyata bölünmez; **satır düzeltmesi** (adjustment) olur. Satıcı indirimi ve pazaryeri indirimi ayrı tutulur. Fatura matrahının hangi alan olduğu pazaryeri belgesinden alınır (**doğrulanacak, T-P7b**).
   - Komisyon tutarı ve oranı **satır başına saklanır** (`marketplace_order_line`); pazaryerinden geriye yalnız ~1 ay okunabilir.
   - Ödeme: "pazaryeri tahsil etti" anlamında elle ve yakalanmış ödeme kaydı.
   - **Bu altın kural 5'i bozmaz:** tutar istemciden gelmez; sunucumuz mağazanın kimliğiyle, TLS üzerinden, sabit taban adrese yaptığı çağrıyla okur. Tutarın sahibi pazaryeridir; yeniden hesaplamak gerçeği değil tahminimizi yazar. Webhook gövdesindeki tutar kullanılmaz. Bizden giden fiyat ise kurala uyar: TRY fiyatından sunucuda hesaplanır.
3. **Stok tek doğruluk kaynağı bizim envanterdir.** Giden değer `max(0, satılabilir − stock_buffer)` (pazaryeri üst sınırında kırpılır); her gönderimde yeniden okunur; kanal kilidi altında **önce o kanalın siparişleri çekilir, sonra stok gönderilir** (aradaki satış geri yüklenmesin). Okunabiliyorsa onay bekleyen paket (Trendyol `Awaiting`) siparişsiz rezervasyon olur (**doğrulanacak, T-P5**). Pazaryerinde elle değiştirilen stok ve fiyat uzlaştırma işinde düzeltilir; **içerik kendiliğinden ezilmez**, "pazaryerinde farklı" rozeti alır.
4. **Webhook güvenliği ve sipariş tekilliği.** Uç `POST /hooks/marketplaces/:channel/:token`; `x-api-key` zarfla saklanan anahtarla sabit zamanlı karşılaştırılır; `webhook-events` ile tekrar tanıma. Gövde **yalnız ipucudur**: kayıt API'den yeniden okunur. Tekillik **uzak sipariş numarasıdır** (`marketplace_order`), paket kimliği değil: bölünen paket, kısmi iptal ve "tedarik edilemedi" yeni paket kimliği doğurur ama yeni sipariş açmaz (`marketplace_package.superseded_by`, `marketplace_order_line` uzak satır kimliğiyle). Doğru anahtarlı istek kanal durumundan bağımsız 200 alır (404 webhook'u pazaryerinde pasife düşürür).
5. **İçe alınan alıcı verisi (KVKK).** Ad, adres, telefon yalnız siparişi yerine getirmek içindir, sipariş saklama süresine tabidir. **Müşteri hesabı açılmaz**: alıcı e-postası siparişe yazılmaz ve `customer` bağlanmaz (`createOrderWorkflow` e-postadan misafir müşteri açtığı için kullanılmadı, §2; aksi hâlde alıcı segmente ve toplu mesaja sızardı). Pazarlama izni yok, İYS'ye, kampanya listelerine ve dönüşüm API'lerine (Meta/GA4) girmez. TCKN/VKN yalnız fatura bizim modülden kesilecekse şifreli tutulur (`docs/kvkk-envanter.md` "pazaryeri alıcısı"). Ham yanıt ve webhook gövdesi loglanmaz.
6. **Mağaza başına kendi kimlik bilgisi.** Kanal başına `integration-credentials` sağlayıcısı (`trendyol`, `n11`); sırlar zarfla mühürlenir, geri okunmaz, loga girmez; kimlik alanı (satıcı no, test modu) değişince sırlar yeniden istenir; kaydetmeden önce sağlık çağrısı. Trendyol `User-Agent` entegratör adı `TRENDYOL_INTEGRATOR_NAME`'den (varsayılan `SelfIntegration`). Taban adres değişkenleri yalnız geliştirme ve testte.
7. **Bayrak, duraklatma, askı.** Bayraklar kanal başınadır: `marketplaces.trendyol`, `marketplaces.n11`; `owner: platform`, varsayılan kapalı (Büyüme). Kapalı plan yeni hesap bağlayamaz (403 `marketplaces.<kanal>_not_in_plan`). Kanal durumları (`active`/`paused`/`paused_zero`/`suspended_plan`/`suspended_auth`) ve davranışları pazaryeri.md §9'dadır; özü: **satılmış siparişin içe alınması ve paket bildirimi hiçbir mağaza ya da plan kararıyla kesilmez.** Bayrak kapanınca ya da paket askıya düşünce bir kez stok 0 gönderilir (ilanlar satmaya devam etmesin), sipariş çekme ve paket bildirimi 30 gün sürer, sonra durur. Geri açılışta son pencereden geri doldurma yapılır; pazaryeri sınırını (Trendyol 1 ay, N11 15 gün) aşan boşluk `import_gap` sorunu olur; webhook okunur, pasifse yeniden kaydedilir. 401/403 tek seferde kanalı durdurmaz: ardışık 5 hata + ≥15 dk eşiği, 403 ayrı kod, sağlık geri gelince kendiliğinden açılma.
8. **İstemci, oran sınırı, devre kesici.** Ortak `lib/clients` (zaman aşımı, `Retry-After`'a uyan yeniden deneme, hata günlüğü). **Pazaryeri çağrısı worker'da koşar**; panel eylemi `async-job` açar. Panelde eşzamanlı kalan kısa okumalar dahil bütün çağrılar **Redis'teki** kanal + hesap + grup kovasından geçer (server ve worker ayrı süreçken bellek içi kova sınırı iki kez harcar). Devre kesici **grup başınadır**: ürün yazmadaki 5xx sipariş çekmeyi durdurmaz. Her zamanlanmış iş kanal × tür Redis kilidi alır.
9. **`order.placed` aboneleri: kaynak filtresi.** Tek yardımcı `isMarketplaceOrder(order)` (sales channel'dan) ve **abone başına izin tablosu** (`lib/marketplaces/subscriber-policy.ts`). Başlangıç tablosu: çalışır: `staff-order-alerts`, `stock-short-alerts`, `order-exchange-rate`, `einvoice-queue` (yalnız fatura yolu "bizim modül" ise); çalışmaz: `order-placed-message`, `conversions`, `order-contracts`, `checkout-consents`, `fraud-review`, `parcel-messages`, `return-messages`, `wholesale-order-stamp`, `booking-orders`. `order.placed` dinleyen her abone tabloda olmak zorundadır; olmayanı test kırar (yeni abone yazan karar vermek zorunda kalır). Alıcıya bizden e-posta/SMS gitmez: iletişim pazaryerinindir.
10. **Kopya instance koruması.** Yedekten kurulan staging, mühürlü anahtar ve `enabled=true` ile gerçek pazaryerine stok yazar ve siparişi çift alırdı. Bağlanırken `marketplace_channel.bound_instance` instance kimliğiyle doldurulur (kaynağı S1'de seçilir: ortamdaki instance kimliği ya da kurulumda üretilen kimlik; bugün env'de yok). Eşleşmeyen instance'ta işler ve webhook işleme durur, panel "bu kopya bağlı değil; yeniden bağla" der. Üst panel satıcı no özetinin tekilliğini denetler (aynı satıcı iki instance'ta → uyarı). Kimlik kaynağı (S1, #640 güvenlik incelemesi O1): kurulumun kendi `INSTANCE_ID`'si (her kurulumda üst panel üretir; kopya/yedekten kurulan örneğe taşınmaz), yoksa `TENANT_ID`'den türetilen değer.
11. **Fazla satış.** Satış pazaryerinde olmuştur: stok yetmese de sipariş **her durumda açılır**; rezervasyon `allow_backorder` ile yapılır (envanter modülü stok denetimini atlar; T-P5'te doğrulandı), rafta olmayan eksik adet mevcut `ORDER_STOCK_SHORT` işaretiyle yazılır ve `marketplaces.oversold` anında gider. Mağaza tedarik eder ya da satır/adet bazlı "tedarik edilemedi" der.

## Alternatifler

| Seçenek | Neden değil |
|---|---|
| Hazır entegratör | Mağaza başına ek ücret, veri dışarıda, farklılaşma kaybı |
| Siparişi sepet yoluyla açmak | Katalog fiyatı ve promosyon devreye girer; pazaryeri tutarı yazılamaz |
| Pazaryeri siparişini kanal kuralıyla yeniden fiyatlamak | Tahsil edilen tutardan sapar; muhasebe ve fatura yanlış |
| Stokta pazaryerini de kaynak saymak | Çakışma ve fazla satış; tek kaynak ikas ve Shopify kalıbı |
| Tekilliği paket kimliğine bağlamak | Bölünen pakette ikinci sipariş ve ikinci rezervasyon |
| Askıda her işi durdurmak | İlanlar satmaya devam eder, siparişler kaçar, webhook pasife düşer |
| Webhook gövdesine güvenmek | İmza yok; sahte gövde sipariş açabilirdi |
| Adaptörü ikinci kanal gelince genelleştirmek | Sahip iki kanalı birlikte istedi; arayüz ikinci kanalda kırılır |

## Sonuçlar

- `modules/marketplace` tabloları standart §4'te; sipariş için üç tablo (sipariş, paket, satır).
- İlk kez "tutarı dışarıdan gelen" sipariş: tutar yalnız API'den, testle sabitlenir (T-P5). Abone izin tablosu testi yeni `order.placed` abonelerini karar vermeye zorlar.
- Güvenlik incelemesi S1, T-P5, T-P6, T-P7c, T-P8 ve N11'de zorunlu.
- Vitrin ve SEO etkilenmez; pazaryeri sales channel'ının arama ve feed sorgularına girmediği T-P3'te denetlenir.
- Hepsiburada, Amazon, Etsy şirket kurulunca aynı sözleşmeye yeni adaptör olarak eklenir.

## Ek (2026-12-01, PR #644 güvenlik incelemesi)

- **Sipariş tekilliği içe almada da korunur.** `marketplace_order` hiç silinmez. Başarısız içe alma satırı `failed` bırakır, sonraki okuma yeniden dener. İş akışı Medusa siparişini aynı işlemde satıra yazar (`bindOrderRowStep`, telafisi siler); sonraki deneme bu siparişi yeniden bağlar, ikincisini açmaz. Bağlandıktan sonraki hata (sorun kaydı dahil) siparişi geri almaz.
- **Bir siparişi tek koşu içe alır.** Bekleyen satır koşullu `UPDATE … WHERE state IN (…)` ile `importing` olarak sahiplenilir; 15 dakikadan eski sahiplenme ölü koşu sayılır. Koşunun 7 dakikalık bütçesi var (kanal kilidi 10 dakika); bütçe biterse okunmayan aralık sonraki koşuya kalır.
- **Tanınmayan paket durumu hiçbir şeyi değiştirmez**, yalnız sorun kaydı açar. İptal sayılmış sipariş yeniden canlı görünürse kendiliğinden açılmaz, `state_conflict` düşer.
- **Geçersiz tutar sipariş açmaz:** negatif fiyat ya da indirim ve satır tutarını aşan indirim `state_conflict` olur (§2 tutar istisnası yalnız tutarlı veri için geçerlidir).
- **Pazaryeri siparişinde paneldeki iade, iptal, talep, değişim, iade kaydı ve sipariş düzenleme 409 `marketplaces.order_managed` alır.** Ödeme yalnız "pazaryeri tahsil etti" kaydıdır; burada iade yazmak para hareketi olmadan muhasebeye "iade edildi" düşürürdü. İptal ve iade pazaryerinden gelir (T-P6, T-P8).
- Satıra ürün ve varyant adı, SKU ve görsel yazılır (paketleme ve fatura için). Kargo yöntemi siparişe T-P7a'da eklendi (0 tutarlı, gizli sistem seçeneği; pazaryeri.md §6). Para birimine uyan bölge yoksa sipariş bölgesiz açılır.
- Ertelenenler: kısmi iptalde sipariş ve tahsilat düzeltmesi (O6) ve KVKK silme aramasındaki sınır (D6) T-P7b'de kapanır (`docs/entegrasyonlar/pazaryeri-standardi.md` §6). Trendyol indirim alanının birimi (D2) F16'da doğrulanır.

## Ek (2026-12-03): pazaryerinden ürün aktarma

Satıcının Trendyol/N11'deki ürünleri kataloğumuza alınır (ayrıntı: `docs/entegrasyonlar/pazaryeri.md` §14). Kararlar:

- **İki aşama.** Tarama kataloğa yazmaz (`marketplace_import_run`, `marketplace_import_item`); satıcı inceleyip seçer, aktarma ayrı başlar. Kanal başına tek etkin koşu (kanal kilidi + kısmi tekil indeks).
- **İlan yeniden yaratılmaz, benimsenir.** Pazaryerindeki ilan anahtarı (`remote_key`) ve grup anahtarı (`remote_group_id`) ilan satırına yazılır; güncellemede pazaryerinin grup anahtarı korunur (bizim ürün kimliğiyle değiştirilmez).
- **Yeni ürün katalog içe aktarmanın kendi yoluyla açılır** (plan, `importProductWorkflow`, paket ürün sınırı kancası); ilanlar aynı workflow'da yazılır, telafi ikisini birlikte geri alır. Görseller ürün açıldıktan sonra migration indiricisiyle (SSRF, boyut, tür); başarısız ürün görsel indirmez.
- **Çakışma kendiliğinden çözülmez.** Varyantlar ürünlerimiz arasında bölünüyorsa, kodlar çelişiyorsa ya da eksikse kalem satıcıyı bekler; hedef ürünü satıcı seçer, başka ürünümüze denk gelen varyant bağlanmaz.
- **Fiyat.** Varsayılan: bizim fiyat = pazaryeri satış fiyatı, benimsenen ilan pazaryeri fiyatını sabit fiyat olarak korur (`keep_marketplace_prices`; yalnız 1 kuruş ve üstü). Pazaryerinde 0 olan fiyat fiyatsız sayılır: ürün taslak kalır. Tutarlar kuruş, negatif ya da güvenli tamsayı dışı değer kalemi çakışmaya düşürür.
- **Stok (ürün kararı, PR #683 incelemesi).** Benimsenen ilan pazaryerinde canlıdır; satıcının açık kararı olmadan bizim eksik stoğumuz onu sıfırlamaz. Bağlarken bizim satılabilir stok herhangi bir varyantta pazaryerindekinden azsa (0 dahil), yeni üründe stok kanalın deposuna yazılmadıysa ürünün ilanları bekler (`draft`, `stock_mismatch`, iki adet kalemde). Satıcı seçer: pazaryerinin adedi bizim depoya yazılır ya da bizim stok olduğu gibi gider; karar denetim kaydına yazılır. Ayrıca benimsenen ilana (`zero_guard`) ilk stok gönderiminden ya da satıcı kararından önce 0 gönderilmez; satıcının kendi sıfırlayarak durdurma komutu bunun dışındadır.
- **Varsayılan taslak**, SEO alanları boş (kopya içerik; şablonlar doldurur). Özellikler eşleme yokken `metadata.marketplace_attributes`'te.
- **Yeniden çalıştırma tekildir:** ilan anahtarı tekil indeksli; kalemin anahtarları zaten bağlıysa önceki denemenin ürünü kabul edilir, anahtarsız kalemde ürünün içe aktarma işareti (kanal + grup anahtarı). Kalem en çok üç kez denenir; sessiz koşuyu kurtarma işi en çok üç kez sürdürür, sonra koşu `failed` ve sorun kaydı.
- **Kodlar harf büyüklüğüne bakılmadan** (boşluksuz) eşlenir; bizimkiyle eşleşmiş kod yeni ürüne yazılmaz. Taslak ürünlerle açılan kategori kapalı açılır (yayımlayarak aktarmada etkin).
- Uzak metinler (başlık, marka, kategori, özellik, açıklama) uzunlukla kesilir; açıklama HTML'i içerik belgesine çevrilir; uzak yük loga yazılmaz.
- **PR #690 güvenlik incelemesi.** (1) Pazaryerinin liste fiyatı benimsemeden sonra yalnız 10 gün korunur (ayrı sütun `marketplace_prices`, `adopted_on`); sonra ya da satış fiyatı değişince kalıcı düşer, normal kural + 10 gün tavanı uygulanır. (2) 24 saatten eski taramayla aktarma başlamaz (409 `import_scan_stale`). (3) Bağlanamamış varyant (içe aktarılmış ya da anahtarsız varyantla bağlanmış ürün) içerik gönderiminde yeni ilan açmaz, `listing_unlinked` sorunu olur. (4) Sorunu açan iş kapatır: içerik gönderimi kendi kodlarını, stok eşitlemesi stok kodlarını.

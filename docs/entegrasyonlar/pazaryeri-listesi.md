# Pazaryeri ve satış kanalı listesi: erişim, zorluk, sıra

> Durum: **araştırma** (2026-12-01, Oğuzhan). Kod yok. Sahip sorusu: "Hangi pazaryerleri var, üyeliğimiz olmadan entegrasyon yazabilir miyiz, belgeler açık mı, zorlukları ne; ona göre sıraya koyalım."
> İlgili: [pazaryeri-standardi.md](pazaryeri-standardi.md) (ortak sözleşme, yetenek matrisi), [pazaryeri.md](pazaryeri.md) (Trendyol planı).
> **(D)** = resmi kaynaktan doğrulanmadı (ikincil kaynak: entegratör blogu, Odoo/Shopify eklentisi, satıcı rehberi). İlgili PR resmi belgeyle doğrular.
> Talep puanı rakiplerin desteğine dayanır: Ticimax (22 yurt içi + 8 yurt dışı kanal), ZunaPro, ikas (19 yurt içi + 7 yurt dışı, üst pakette), Sentos (IdeaSoft uygulaması), BirFatura.

## 0. Kısa cevaplar

1. **Belgeler açık mı?** Trendyol, N11, İdefix, Amazon SP-API, Etsy, eBay, Allegro, Ozon, Google, Meta belgeleri oturumsuz okunuyor. **Hepsiburada ve Çiçeksepeti belgesi oturumsuz 403** veriyor; Pazarama, PttAVM, Modanisa ve ikinci halka TR pazaryerlerinin (Koçtaş, Boyner, Flo, LCW, Beymen…) belgesi ya yalnız satıcıya veriliyor ya da bulunamadı.
2. **Üyeliksiz yazabilir miyiz?** İstemciyi ve eşlemeyi belgeyle **yazabiliriz**, ama gerçek uçla **sınamak için hemen her yerde bir satıcı hesabı** (ya da test kullanıcısı) gerekir. Tam anlamıyla hesapsız uçtan uca sınanabilenler: **eBay** (ücretsiz geliştirici hesabı + sandbox), **Allegro** (sandbox'ta hesap açılıyor), **Google Merchant** (test hesabı), **Meta** (test ticari hesabı), **XML akışları** (Akakçe, Cimri, Epey: yalnız dosya üretimi). Amazon sandbox'ı statik ve yine bir satıcı hesabına bağlı uygulama ister.
3. **"Amazon/Etsy/Hepsiburada başvurusu Trendyol gibi olmuyor mu?"** → §5. Kısaca: **Hepsiburada evet** (satıcı panelden entegratör tanımlar), **Amazon ve Etsy hayır** (çok satıcıya hizmet için platform olarak biz başvururuz, inceleme ve güvenlik değerlendirmesi var).

## 1. Erişim modelleri (sütunlarda kısaltma)

| Kod | Anlamı | Örnek |
|---|---|---|
| **S** (satıcı anahtarı) | Satıcı kendi panelinden API anahtarı/şifresi alır, bizim panele yapıştırır. Platform olarak kayıt yok ya da yalnız biçimsel (`User-Agent` adı). | Trendyol `SelfIntegration`, N11, Pazarama, İdefix, Ozon |
| **E** (entegratör tanımı) | Satıcı panelde bizim entegratör kullanıcımızı seçer/ekler; bizim bir kez entegratör olarak tanınmamız gerekir. | Hepsiburada, PttAVM (D) |
| **P** (platform uygulaması) | Biz geliştirici/uygulama olarak başvururuz; inceleme, güvenlik anketi, bazen pentest. Satıcı OAuth ile bize yetki verir. | Amazon (public developer), Etsy (Commercial Access), eBay, Meta (App Review), Temu, AliExpress |
| **F** (akış) | API yok ya da gerekmez; biz URL'de XML/CSV yayımlarız, kanal çeker. | Akakçe, Cimri, Epey, Google/Meta/Pinterest feed, Fruugo |

## 2. Türkiye pazaryerleri

Zorluk 1 kolay … 5 zor. Talep 1 az … 5 çok. Gün: ortak adaptör çekirdeği (Trendyol ile kurulan) hazırken tek kanalın MVP'si (ürün + stok/fiyat + sipariş + kargo/fatura bildirimi + iade görme).

| Kanal | Belge (URL) | Üyeliksiz okunur/yazılır mı | Deneme ortamı | Erişim | API | Zorluk | Talep | Gün |
|---|---|---|---|---|---|---|---|---|
| **Trendyol** | developers.trendyol.com | ✅ okunur, yazılır; sınama satıcı hesabıyla | ⚠️ `stageapigw`, sabit IP izni | S (`<sellerId> - SelfIntegration`; entegratörse `- <ad>`) | REST, Basic | 3: toplu iş + batch takibi, katman bazlı oran sınırı, sık alan değişikliği | 5 (herkes) | sürüyor (P1 birleşti; kalan ~8) |
| **Hepsiburada** | developers.hepsiburada.com | ❌ belge oturumsuz 403; ikincil OpenAPI kopyaları var (D) | ✅ her alanın `-sit` ikizi (D); test kullanıcısı HB'den istenir (D) | **E**: satıcı "Hesabım > Entegrasyon > Entegratör Bilgileri"nde entegratör kullanıcımızı arar ve kaydeder (IdeaSoft yardım sayfası) | REST, Basic (panel kullanıcısı) + merchantId (D) | 3: katalog eşleme/moderasyon, belge erişimi | 5 (herkes) | 6–8 |
| **N11** | developer.n11.com | ✅ portal açık; alt sayfalar (D) | ❌ belgede yok (D) | S (`appKey`/`appSecret`), onay yok | REST + **SOAP** (iade, fatura, soru) | 3: iki protokol, tek durum/çağrı sipariş sorgusu | 4 (herkes) | 6–8 |
| **Amazon.com.tr** | developer-docs.amazon.com/sp-api | ✅ okunur | ⚠️ statik sandbox, gerçek hesaba bağlı uygulama ister | **P** (çok satıcı için public developer) ya da satıcının kendi private uygulaması | REST, LWA OAuth | 4: kayıt + PII güvenlik değerlendirmesi, Product Type şemaları, feed'ler | 4 (Ticimax, ZunaPro, ikas, Sentos) | 12–15 (AB ile birlikte) |
| **Çiçeksepeti** | apis.ciceksepeti.com/docs | ❌ 403; bilgiler ikincil (D) | ❌ yok (D) | S: onaylı satıcıya `x-api-key` (D) | REST (D) | 2–3: belge erişimi; hediye/kişiye özel alanlar | 3 (Ticimax, ZunaPro, Sentos, ikas hesaplayıcı) | 4–5 |
| **Pazarama** | isortagimapi.pazarama.com (docs yolu 404; belge satıcı panelinde (D)) | ⚠️ belge açık değil (D) | ❌ bilinmiyor | S: panel "Entegrasyon Bilgileri" → API key + secret | REST (D) | 2: Trendyol'a benzer | 3 (Ticimax, ZunaPro resmi API, BirFatura) | 3–4 |
| **İdefix** | developer.idefix.com | ✅ açık; "Canlı - Test Ortam Bilgileri" sayfası var | ⚠️ test ortamı belgede anılıyor, ayrıntı (D) | S: panel "Entegrasyon Bilgileri" (BirFatura) | REST (`merchantapi.idefix.com`) | 2: ürün, stok/fiyat, sipariş, iade, soru grupları tam | 3 (Ticimax, ZunaPro, BirFatura; kitap/kırtasiye/hobi) | 4–5 |
| **PttAVM** | belge bulunamadı | ❌ API hesabı kategori yöneticisinden istenir (BirFatura) | ❌ (D) | E/S karışık, kaynaklar çelişkili (D) | REST mi SOAP mı belirsiz (D) | 4: belge yok, destek bağımlı | 2 (Ticimax, Sentos, ZunaPro) | 4–6 |
| **Modanisa** | marketplace.modanisa.com/api (D) | ❌ belge satıcıya (D) | ⚠️ staging adresi var (Odoo eklentisi, D) | S: Basic + `User-Agent … - SelfIntegration` (Trendyol kalıbı, D) | REST (D) | 2: Trendyol'a çok benzer (D) | 2 (tesettür modası nişi; Ticimax, ZunaPro) | 3–4 |
| **Trendyol Go / Hepsiburada hızlı teslimat** | Trendyol belgesinde ayrı bölüm (D) | — | — | Ana hesapla (D) | REST | 3: mağaza/şube stoku, saatlik teslim | 1 (market/yerel teslim; bizim sektörsüz katalog için niş) | sonra |
| **İkinci halka TR** (Koçtaş, Teknosa, Boyner, Flo, LC Waikiki, Beymen, MediaMarkt, Getir Çarşı, Hopi, Lazımbana, Turkcell Pasaj) | çoğu yayımlanmamış; **Teknosa ve MediaMarkt Mirakl** kullanıyor (Mirakl duyurusu); diğerleri (D) | ❌ çoğu satıcıya özel; Mirakl belgesi (developer.mirakl.com) açık | Mirakl'da operatör başına (D) | S (Mirakl: satıcı panelinde API anahtarı) | REST (Mirakl MMP), diğerleri (D) | 3: tek tek kanal; Mirakl tek adaptörle birden çok kanal | 1–2 (Ticimax/ZunaPro listesinde var, talep sektörlü) | Mirakl genel 6–8, +1/operatör |

## 3. Yurt dışı pazaryerleri

| Kanal | Belge | Üyeliksiz okunur/yazılır mı | Deneme ortamı | Erişim | API | Zorluk | Talep | Gün |
|---|---|---|---|---|---|---|---|---|
| **Amazon AB/ABD** (SP-API) | developer-docs.amazon.com/sp-api | ✅ | ⚠️ statik sandbox | **P**: public developer kaydı (açık web sitesi, profil, inceleme 1–2 hf), PII rolü için 14 ek güvenlik sorusu + veri güvenliği değerlendirmesi; 24 sa olay bildirimi, 90 gün log; PII'de 30 gün silme, 180 günde tarama, yıllık pentest. Appstore'da listeleme zorunlu. Yıllık SP-API ücreti iptal edildi (developer.amazonservices.com duyurusu) | REST, LWA | 4–5 | 4 (Ticimax Amazon.de, ZunaPro, ikas) | TR ile ortak, +3–4 |
| **Etsy** | developers.etsy.com | ✅ | ❌ yok | **P**: önce Personal App (kendi mağaza; ≤5 mağazaya paylaşılabilir), sonra el ile incelenen **Commercial Access**; ret hakkı Etsy'de, kuyruk uzun | REST, OAuth2 PKCE | 3: takip no yalnız onaylı fulfillment partner, deneme yok | 3 (zanaat/niş; Ticimax, ikas, ZunaPro) | 5–7 |
| **eBay** | developer.ebay.com | ✅ ücretsiz geliştirici hesabı (~1 iş günü) | ✅ **tam sandbox**, sahte para | P (OAuth; üretim anahtarı için hesap silme bildirimi uç noktası gerekir (D)) | REST (Sell Inventory/Fulfillment) | 3: politika nesneleri, site kimlikleri | 2 (TR'de GittiGidiyor kapandı; yalnız sınır ötesi; ZunaPro) | 8–10 |
| **AliExpress** | openservice.aliexpress.com | ⚠️ kısmen; ISV kaydı ister | ⚠️ (D) | P (ISV + satıcı panelde Open Platform sözleşmesi, AppKey/Secret) | TOP ağ geçidi, imzalı istek | 4: Çince ağırlıklı belge, imza | 2 (Ticimax, BirFatura; TR yerel satıcı programı var) | 8–10 |
| **Temu** | partner.temu.com (D) | ❌ belge uygulama kaydı sonrası (D) | ⚠️ test mağazası (D) | P (Seller Center geliştirici portalı, app_key/secret, OAuth) (D) | REST (D) | 4 | 2 (Ticimax, ZunaPro) | 8–10 |
| **Allegro** (PL) | developer.allegro.pl | ✅ | ✅ **sandbox'ta hesap açılır** | P (uygulama kaydı, OAuth; kurallar developer.allegro.pl/rules) | REST | 3: Lehçe katalog, ürün tabanlı ilan | 1 (TR'de rakip desteği yok) | 6–8 |
| **Ozon** (RU) | docs.ozon.ru/api/seller | ✅ | ❌ (D) | S: satıcı kabininde Client-Id + Api-Key | REST | 3: Rusça, yaptırım/ödeme riski | 1–2 (ZunaPro) | 6–8 |
| **Wildberries** (RU) | dev.wildberries.ru (D) | ✅ (D) | ❌ (D) | S: satıcı panelde token (D) | REST | 3 | 1 | 6–8 |
| **Trendyol International** (RO, GR, AE, SA…) | developers.trendyol.com/int | ✅ | ⚠️ (D) | S, Trendyol ile aynı kimlik; vitrin kodu başlığı, AB KDV no ister (ChannelEngine, D) | REST | 2 (Trendyol adaptörünün uzantısı) | 2 | 2–3 |
| **Hepsiglobal** | (D) | ❌ | (D) | HB hesabı üzerinden (D) | (D) | (D) | 2 (Ticimax) | HB'den sonra bakılır |
| **eMAG** (RO/BG/HU) | belge hesap açılınca (D) | ❌ (D) | (D) | S (D) | REST (D) | 3 | 1 (Ticimax) | 5–6 |
| **Fruugo** | fruugo.com satıcı rehberi (D) | ⚠️ | — | F (ürün akışı) + sipariş API (D) | XML/CSV feed + REST | 2 | 1 (Ticimax) | 3–4 |
| **Walmart, Noon, Shein, Kaufland, Otto, Zalando** | açık (Walmart, Kaufland) ya da davetli | ✅/❌ | Walmart sandbox var | Walmart ABD şirketi ister; Shein/Zalando davetli (D) | REST | 4 | 1 (Ticimax Shein; ZunaPro Kaufland/Otto/Zalando) | sonra |

## 4. Pazaryeri dışı satış kanalları

| Kanal | Bizde durum | Erişim | Zorluk | Talep | Gün |
|---|---|---|---|---|---|
| **Google Merchant Center** (Shopping + ücretsiz listeleme) | ✅ akış var (`lib/feeds/google.ts`) + `modules/google-merchant`. Content API 2026-08-18'de kapandı; yalnız **Merchant API** yazılır | F (URL) ya da P (OAuth, mağaza başına); test hesabı var | 2 | 5 | API tarafı eksikse 3–4 |
| **Meta katalog** (Facebook/Instagram) | ✅ akış var (`lib/feeds/meta.ts`) | F yeterli; API için `catalog_management` + `business_management` **App Review** (ekran kaydı); incelemeye kadar yalnız test ticari hesabı | 1 (F) / 3 (API) | 4 | API: 4–5 |
| **Akakçe, Cimri** | ✅ akış var (`lib/feeds/akakce.ts`, `cimri.ts`) | F; mağaza başvurusu satıcıda | 1 | 4 | 0 |
| **Epey** | ❌ | F (XML biçimi (D)) | 1 | 2 | 1 |
| **Pinterest katalog** | ❌ (Google akışı çoğunlukla yeter (D)) | F | 1 | 2 | 0,5–1 |
| **TikTok Shop** | ❌ | P (Partner Center) | 3 | 0: **TR'de açık değil** (ikas rehberi; TikTok 2026-05 Avrupa genişlemesi TR'yi saymıyor), yalnız TikTok katalog/reklam akışı | açılınca bakılır |

## 5. "Trendyol gibi olmuyor mu?" (kanal kanal)

Trendyol modeli: satıcı panelden anahtarı alır, bize verir; biz `User-Agent`'a adımızı yazarız; platform olarak başvuru, inceleme, güvenlik testi yok.

| Kanal | Trendyol gibi mi | Fark |
|---|---|---|
| **Hepsiburada** | **Büyük ölçüde evet.** | Satıcı anahtar yapıştırmaz; panelinde bizim **entegratör kullanıcımızı** arayıp ekler (~5 dk'da etkin). Bunun için bizim HB'de bir kez **entegratör kullanıcısı** almamız gerekir (HB entegrasyon ekibiyle yazışma; süreç ve test kullanıcısı (D)). Belgeye erişim de bu yolla açılır. |
| **N11, Pazarama, İdefix, Çiçeksepeti, Modanisa** | **Evet.** | Satıcının panelindeki anahtar yeter; platform onayı yok (Çiçeksepeti'nde satıcının API erişimi 3–5 günde açılır (D)). |
| **PttAVM** | **Kısmen.** | API hesabını satıcı kategori yöneticisinden ister; belge destek üzerinden gelir. |
| **Amazon** | **Hayır.** | Tek satıcı kendi hesabında **private** uygulama açıp kendini yetkilendirebilir (Trendyol'a yakın, ama satıcının geliştirici kaydı yapması gerekir; bir KOBİ için ağır). Bizim **çok mağazaya** hizmet vermemiz için **public developer** kaydı: açık web sitesi, profil, 1–2 haftalık inceleme, sipariş adresi (PII) için güvenlik değerlendirmesi, yıllık pentest, Appstore listesi. Satıcı OAuth ile yetki verir. **Kayıt haftalar sürer, hemen başlanmalı.** |
| **Etsy** | **Hayır.** | Önce bizim Personal App'imiz (bir Etsy hesabı gerekir), sonra **Commercial Access** başvurusu (el ile inceleme, ret olabilir, kuyruk uzun). Personal App ile en çok ~5 mağazaya bağlanılabilir; daha fazlası Commercial ister. Takip no göndermek için ayrıca fulfillment partner onayı. |
| **eBay, AliExpress, Temu, Allegro** | **Hayır.** | Hepsi platform uygulaması (OAuth). eBay ve Allegro'da kayıt hızlı ve sandbox serbest; AliExpress ve Temu ISV/partner onayı ister. |
| **Ozon, Wildberries** | **Evet** (anahtar modeli). | Ama TR satıcısının bu kanallara girişi ayrı mesele. |

## 6. Önerilen sıra

Ölçüt: **talep × kolaylık × erişim** (erişim: belgeyi bugün okuyup hesapsız ne kadar ilerleyebiliyoruz). Uzun kayıtlar (Amazon, Etsy, HB entegratör) **bugünden** başlatılır, kod sırası ondan bağımsız yürür.

**Katman 1: şimdi (TR'nin çoğu)**
1. **Trendyol** (sürüyor). Ortak çekirdeği o kurar.
2. **Hepsiburada.** Talep 5; tek engel belge ve entegratör kullanıcısı → **bugün HB'ye entegratör başvurusu** yapılır; beklerken ikincil OpenAPI'lerle istemci yazılır.
3. **N11.** Talep 4, belge açık, onay yok; SOAP için tek ek istemci.
4. **Amazon (TR + AB tek adaptör).** Talep 4 ve yurt dışının ana kapısı; kod 12–15 gün ama **public developer kaydı hemen başlar** (web sitesi ve güvenlik politikası belgeleri hazırlanır).

**Katman 2: kolay kazanç (Trendyol kalıbı, her biri 3–5 gün)**
5. **İdefix** (belge açık, test ortamı var) · 6. **Pazarama** · 7. **Çiçeksepeti** (hediye/kişiye özel nişi) · 8. **Etsy** (zanaat nişi, ilk müşterinin bıçak ürünü için yurt dışı kanal; Commercial Access başvurusu Katman 1'de başlar) · 9. **Trendyol International** (Trendyol adaptörünün uzantısı).

**Katman 3: müşteri isterse**
Modanisa (moda/tesettür), PttAVM (belge destekten), **Mirakl genel adaptörü** (Teknosa, MediaMarkt ve Mirakl kullanan diğerleri; tek iş, çok kanal), eBay, AliExpress, Temu, Epey, Pinterest, Meta katalog API'si.

**Dışarıda (şimdilik):** Allegro, Ozon, Wildberries, eMAG, Fruugo, Walmart, Noon, Shein, Kaufland/Otto/Zalando, Trendyol Go, Getir Çarşı, TikTok Shop (TR'de yok). Talep çıkarsa Katman 3'e alınır.

**Pazaryeri dışı:** Google, Meta, Akakçe, Cimri akışları zaten var. Eksik olan yalnız Google **Merchant API** doğrulaması (Content API kapandı) ve Epey/Pinterest akışı (1 gün); bunlar pazaryeri sırasını beklemeden ayrı küçük iş.

## 7. Hiç satıcı hesabı olmadan ne kadar yapılır

| Seviye | Kanallar | Açıklama |
|---|---|---|
| **Tam: yaz + uçtan uca sına** | eBay (sandbox), Allegro (sandbox), Google Merchant (test hesabı), Meta katalog (test ticari hesabı), Akakçe/Cimri/Epey/Pinterest (dosya) | Hesapsız tamamlanır; ama eBay/Allegro talebi düşük. |
| **Yazılır, sahte sunucuyla sınanır; canlı sınama hesap ister** | Trendyol (stage'e sabit IP + hesap), N11, İdefix, Amazon (sandbox geliştirici kaydı ister; kayıt için satıcı hesabı gerekir (D)), Etsy, Ozon | Belgeden istemci + kayıtlı yanıtlarla sözleşme testi (pazaryeri-standardi §5 kalıbı); ilk gerçek mağazada duman testi. |
| **Belge bile hesap/başvuru ister** | Hepsiburada, Çiçeksepeti, Pazarama, PttAVM, Modanisa, ikinci halka TR, Temu, eMAG | İkincil kaynaklarla taslak yazılabilir ama risklidir; önce belge/test kullanıcısı alınır. |

Pratik öneri: Trendyol, HB ve N11 için **bir deneme satıcı hesabı** (ilk müşterinin ya da şirketin) en ucuz yol; Amazon ve Etsy için **şirket adına** geliştirici hesabı açılır.

## 8. Hemen yapılacak başvurular (kod beklemez)

| Başvuru | Kim | Neden şimdi |
|---|---|---|
| Hepsiburada entegratör kullanıcısı + belge + SIT test kullanıcısı | Sahip/Deniz | Belge 403; HB Katman 1'de |
| Amazon Solution Provider Portal: public developer profili | Sahip | 1–2 hf inceleme + PII değerlendirmesi; açık web sitesi ve güvenlik politikası ister |
| Etsy Personal App → Commercial Access | Sahip | El ile inceleme, kuyruk uzun |
| Çiçeksepeti, Pazarama, İdefix test/canlı API bilgileri | İlk müşteri satıcı hesabı | Belge satıcı panelinde |
| Google Merchant API GCP projesi kaydı | Oğuzhan | Content API kapandı |

## 9. Kaynaklar (2026-12-01)

- Rakip listeleri: ticimax.com/e-ticaret-pazaryeri-entegrasyonlari; zunapro.com/turkey/tr/pazaryeri; ikas.com/tr/pazaryeri-entegrasyonlari; ideasoft.com.tr/konu/app-store/sentos-pazaryeri-app-entegrasyonu.
- Trendyol: developers.trendyol.com (TR ve /int). İdefix: developer.idefix.com. N11: developer.n11.com.
- Hepsiburada: developers.hepsiburada.com (403); entegratör tanımı: ideasoft.com.tr/yardim/hepsiburada-entegrasyonu.
- Pazarama/Çiçeksepeti/PttAVM/Modanisa: birfatura.com, parasut.com, zunapro.com, apps.odoo.com/apps/modules/18.0/modanisa_connector (hepsi (D)).
- Amazon: developer-docs.amazon.com/sp-api (register-as-a-public-developer, sp-api-registration-overview, security-compliance-overview); ücret iptali developer.amazonservices.com.
- Etsy: developers.etsy.com/documentation; help.etsy.com/hc/en-in/articles/360025870013.
- eBay: developer.ebay.com/develop/guides/get-started-with-ebay-apis. Allegro: developer.allegro.pl. Ozon: docs.ozon.ru/api/seller. AliExpress/Temu: ikincil (D).
- Mirakl TR: mirakl.com/blogs/marketplace/accelerating-ecommerce-growth-for-turkish-retailers-mirakl-partners-with-dogma-alares.
- Google: developers.google.com/shopping-content/guides/sunset. Meta: developers.facebook.com/docs/commerce-platform/api-setup. TikTok: newsroom.tiktok.com/tiktok-shop-expands-across-europe.

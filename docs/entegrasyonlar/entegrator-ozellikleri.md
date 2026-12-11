# İyi bir pazaryeri entegratöründe neler olur, bizde ne eksik

> Durum: **araştırma + öneri** (2026-12-01, Oğuzhan). Karar değildir; MVP'ye eklenecekler sahip onayıyla `pazaryeri.md` §2 ve §12'ye işlenir.
> İlgili: `pazaryeri-standardi.md` (§1 yetenek matrisi, §3 kullanıcı standardı, §6 PR sırası), `pazaryeri.md` (§2 kapsam), `docs/20-platform-eksik-analizi.md`.
> Sahip soruları: "İyi bir entegratörde hangi özellikler oluyor, bizde neler eksik, hangilerini yapabiliriz?" · "Reklam yönetimi gibi şeyleri de buradan yapabilir mi, Trendyol reklamı gibi?"

## 1. Kısa cevaplar

**Reklam (Trendyol reklamı vb.): API ile yapılamaz.** 2026-12-01'de Trendyol'un resmi belge dizini (`developers.trendyol.com/llms.txt`) ve N11'in belge menüsü tek tek okundu: ikisinde de reklam, kampanya/flaş indirim katılımı ya da ürün yorumu ucu **yok**. Trendyol reklamları (ürün, mağaza, influencer, Meta/CPAS) yalnız satıcı panelinden yönetilir. Bu yüzden incelenen entegratörlerin hiçbiri pazaryeri reklamı yönetmiyor; Entegra'nın "reklam otomasyonu" kendi e-ticaret sitesi paketi içindir. Hepsiburada'nın belgesi oturumsuz açılmıyor (?); Amazon'un ayrı bir **Amazon Ads API**'si var (Amazon kanalı açılınca değerlendirilir).
Yapabileceğimiz: reklam ve diğer kesintileri **hakediş/cari ekstresinden okuyup kâr raporuna düşmek** (Trendyol "Other Financials" ve cari ekstre uçları; reklam kesintisinin orada ayrı kalem olarak görünmesi (D)), elle reklam gideri girişi. Kendi sitemizin Google/Meta reklamı ayrı konudur (`google-merchant`, `marketing-feeds` modülleri var).

**Eksiklerin özü:** çekirdek (ilan, stok, fiyat, sipariş, kargo, fatura, iade onayı) MVP'de var. Rakiplerin "neden bizi seçmeli" dediği katman eksik: **soru-cevap, hakediş/komisyon ve kâr, buybox ve rakip fiyat, toplu operasyon (etiket, toplama listesi, barkodla paketleme), kanala özel içerik, pazaryerinden ürün içe aktarma.** Bunların çoğunu Trendyol API'si destekliyor; N11 daha dar.

## 2. Kaynaklar ve yöntem

Okunan (2026-12-01): Trendyol belge dizini (llms.txt), N11 belge menüsü (developer.n11.com), rakiplerin kendi tanıtım sayfaları: Sentos (sentos.com.tr), Entegra (entegrabilisim.com), StockMount (stockmount.com), Dopigo (dopigo.com), IdeaSoft ideaConnect (ideasoft.com.tr/ideaconnect), Ticimax (blog ve özellik sayfaları), ikas (pazaryeri sayfası), BirFatura (Trendyol entegrasyon sayfası başlığı). **Tanıtım sayfasında yazmıyorsa "yok" demek değildir**; tabloda yalnız gördüğümüzü yazdık.
Okunamayan/yetersiz: KolayEntegrasyon (alan adı çözülmedi), T-Soft (resmi özellik listesi yok; pazaryeri modülü ikincil kaynakta ~999 ₺/ay), Akinon (Omnitron/Seller Center kurumsal OMS; KOBİ karşılaştırmasına girmez), Nebim/Logo (pazaryeri modülü tanıtımı herkese açık değil), Paraşüt (kendisi entegratör değil; pazaryeri siparişini ortak uygulamalarla faturalar).

**Kısaltmalar.** Kimde: Se Sentos · En Entegra · SM StockMount · Do Dopigo · iC IdeaSoft ideaConnect · Ti Ticimax · ik ikas · Bf BirFatura.
API: ✅ var · ⚠️ kısıtlı/dolaylı · ❌ yok · ? bilinmiyor · (D) doğrulanmadı.
Bizde: **MVP** planlı (T-P3…T-P8, N) · **Sonra** planda "sonra" · **Eksik** planda yok · **Platform** platformda zaten var · **—** uygulanamaz.
Önem: Türk KOBİ satıcısı için 1 (az) – 5 (vazgeçilmez). Efor: iş günü, ortak çekirdeğin üstüne, Trendyol + N11 birlikte (yalnız Trendyol ise yaklaşık %60'ı).

## 3. Trendyol ve N11 API'sinde planın dışında kalan yetenekler

| Yetenek | Trendyol | N11 | Not |
|---|---|---|---|
| Buybox bilgisi | ✅ "Ürün Buybox Kontrol Servisi" (`getBuyboxInformation`, V1/V2) | ❌ | Barkod başına buybox sırası/fiyatı; çağrı sınırı (D) |
| Müşteri soruları | ✅ çek, filtrele, detay, cevapla; stage'de soru üretme | ✅ "Ürün Soru-Cevap Servisi" (menüde REST; standart §1 SOAP diyor, S1'de doğrulanır) | |
| Hakediş, cari, ödeme | ✅ Settlements, Other Financials, Payment Order, cari ekstre | ❌ (D) | Sipariş bazında komisyon buradan |
| Kargo faturası detayı | ✅ "Kargo Faturası Detayları" | ❌ | Gerçek desi/kargo maliyeti → kâr |
| Fatura dosyası | ✅ link **ve** dosya yükleme, silme; Trendyol E-Faturam | ✅ link; n11faturam link | |
| Paket bölme | ✅ | ✅ paket ve miktar bazlı bölme | Plan: "kısmi gönderim sonra" |
| İade reddi | ✅ sebep kodu + dosya | ✅ iade talepleri servisi (ret biçimi (D)) | |
| Kampanya/flaş katılımı | ❌ | ❌ | Yalnız liste fiyatı – satış fiyatı farkı (indirim görünümü) ✅ |
| Reklam | ❌ | ❌ | §1 |
| Ürün yorumları | ❌ | ❌ | |
| Mikro ihracat / depo hizmeti | ✅ AutoFT | ✅ Mikro İhracat, n11depom | Kapsam dışı (F19 ile birlikte bakılır) |

## 4. Özellik kataloğu

### 4.1 Ürün ve ilan

| Özellik | Kimde | Önem | TY | N11 | Bizde | Efor | Öneri — gerekçe |
|---|---|---|---|---|---|---|---|
| Toplu ilan gönderimi | hepsi | 5 | ✅ ≤1000 | ✅ ≤1000 | MVP | — | — |
| Excel ile içe/dışa aktarma | SM, Se, Do | 4 | — | — | Platform (katalog); kanal kolonları yok | 1–2 | Sonraki faz — kanal fiyatı/durumu kolonu Excel'e eklenir |
| Kategori/özellik eşleme | hepsi | 5 | ✅ | ✅ | MVP (PR #635) | — | — |
| Yapay zekâ ile eşleme önerisi | En, iC ("otomatik eşleştirme") | 3 | — | — | Eksik (`ai` çekirdeği var) | 2–3 | Sonraki faz — öneri + onay; çekirdek hazır, kapsamı küçük |
| Varyant gruplama | hepsi | 5 | ✅ `productMainId` | ✅ | MVP | — | — |
| Kanala özel ad/açıklama/görsel | SM, Ti | 3 | ✅ | ✅ | Sonra | 2 | Sonraki faz — "kanal ezmesi" alanı; arama/SEO çakışması yok |
| Görsel kuralları denetimi (boyut, sayı) | iC (dolaylı) | 3 | ⚠️ ret metni | ⚠️ | Eksik | 1 | MVP'ye ekle — gönderim öncesi yerel denetim, ret döngüsünü kısaltır |
| Mevcut ilanları eşleme | hepsi | 5 | ✅ | ✅ | MVP | — | — |
| Pazaryerinden kataloğa ürün aktarma | SM, iC | 4 | ✅ ürün listesi | ✅ satıcı ürün sorgulama | Kapsam dışı | 3–4 | Sonraki faz — pazaryeri kökenli satıcıyı siteye taşımanın en kısa yolu (onboarding) |
| Kanaldan kanala klonlama (TY→N11) | SM, iC | 3 | — | — | Eksik (ortak model sayesinde dolaylı) | 1 | Sonraki faz — ortak katalog zaten bunu sağlar; yalnız eşleme kopyası |
| Set/paket ürün | iC | 2 | ✅ (tek barkod) | ✅ | Platform (Medusa çoklu stok kalemi); Sonra | 1–2 | Sonraki faz — stok = bileşen minimumu |
| Barkod üretme | iC | 3 | — | — | Eksik | 1 | Sonraki faz — barkodsuz üründe GTIN dışı iç barkod; pazaryeri kabulü (D) |
| Tedarikçi XML (içe) | En, SM, iC | 3 | — | — | Eksik (docs/20: segment çıkınca) | 5–7 | Sonraki faz — dropshipping segmenti için; tek başına büyük iş |
| Dropshipping akışı | En (XML), iC | 2 | — | — | Eksik | 5+ | Yapma (şimdilik) — XML gelmeden anlamsız |

### 4.2 Fiyat ve stok

| Özellik | Kimde | Önem | TY | N11 | Bizde | Efor | Öneri — gerekçe |
|---|---|---|---|---|---|---|---|
| Kanal başına fiyat kuralı (% + sabit, yuvarlama) | hepsi | 5 | ✅ | ✅ | MVP | — | — |
| Komisyon/hedef marj bilinçli fiyat | En, Ti | 4 | ⚠️ oran API'de yok; hakedişten öğrenilir | ❌ | Eksik | 1 | MVP'ye ekle — kategori başına komisyon % elle; önizlemede net kalan ve "zarar" uyarısı |
| Döviz bazlı fiyat | Do, iC, Se | 2 | ✅ TRY | ⚠️ | Platform (`exchange-rates`) | 0.5 | Sonraki faz — kural TRY'ye çevirir |
| Zamanlı fiyat (kampanya dönemi) | Ti | 3 | ✅ (biz zamanında göndeririz) | ✅ | Platform (tarihli fiyat listesi); kanala itme yok | 1 | Sonraki faz — liste başlayınca/bitince yeniden gönderim işi |
| Liste fiyatı/indirimli fiyat | Ti | 4 | ✅ | ✅ | MVP (iki fiyat alanı) (D) | — | T-P4'te iki alanın da gittiği doğrulanır |
| Buybox izleme + bildirim | Se, Do | 4 | ✅ | ❌ | Eksik | 2 | Sonraki faz (ilk) — salt okuma, risksiz; "buybox kaybedildi" bildirimi |
| Rakip fiyatına göre fiyat robotu | Se, Do, iC | 3 | ⚠️ yalnız buybox verisi | ❌ | Eksik | 3–4 | Sonraki faz — alt sınır zorunlu, para hesabı testli; fiyat savaşı riski açık yazılır |
| Ortak stok, satışta tüm kanallarda düşme | hepsi | 5 | ✅ | ✅ | MVP | — | — |
| Çoklu depo, kanal→depo seçimi | Do (WMS), iC | 3 | ⚠️ tek stok | ⚠️ | Platform (çoklu depo); kanal bağı (D) | 0.5–1 | MVP'ye ekle — kanal hangi depodan beslenir ayarı; sales channel ↔ stock location |
| Stok tamponu / kanala daha az stok | Ti, iC (kritik stok) | 4 | ✅ | ✅ | MVP (tampon, varsayılan 0) | — | — |
| Tatil modu (stokları 0'la) | — | 3 | ✅ | ✅ | MVP (§3) | — | — |

### 4.3 Sipariş, operasyon, kargo, fatura

| Özellik | Kimde | Önem | TY | N11 | Bizde | Efor | Öneri — gerekçe |
|---|---|---|---|---|---|---|---|
| Tek ekranda tüm kanal siparişleri | hepsi | 5 | ✅ | ✅ | MVP (kanal rozeti/filtre) | — | — |
| Durum eşitleme (Picking, Invoiced…) | hepsi | 5 | ✅ | ✅ | MVP (T-P7a) | — | — |
| Toplu kargo etiketi | SM, Do, iC, Se | 5 | ✅ ortak etiket | ⚠️ toplama talebi | Platform (kendi taşıyıcılar); pazaryeri etiketi toplu değil | 1–2 | MVP'ye ekle — Trendyol ortak etiketini mevcut "toplu etiket" ekranına bağla |
| Toplama (picking) listesi | Do (WMS) | 4 | — | — | Platform ("Toplama listesi" var) | 0.5 | MVP'ye ekle — pazaryeri siparişleri listeye girsin, kanal sütunu |
| Barkod okutarak paketleme/kontrol | Se (mobil) | 3 | — | — | Eksik | 2–3 | Sonraki faz — yanlış ürün iadesini düşürür; tarayıcı = klavye girişi, kamera sonra |
| Paket bölme / kısmi gönderim | iC | 2 | ✅ | ✅ | Sonra | 2 | Sonraki faz — nadir; yeni packageId takibi gerekir |
| Anlaşmalı kargo / kendi taşıyıcı | hepsi | 5 | ✅ | ⚠️ (S1) | MVP (T-P7c) | — | — |
| Desi hesabı | — | 3 | ✅ ürün alanı | ✅ | Platform (ağırlık/ölçü) (D) | — | T-P3 binding'inde |
| Kargoya verme süresi uyarısı | — | 4 | ✅ | ✅ | MVP (`ship_by_approaching`) | — | — |
| Otomatik e-fatura/e-arşiv + link | Se, En, SM, Do, iC, Bf | 5 | ✅ link + dosya | ✅ link | MVP (T-P7b; `einvoice`: Paraşüt, BirFatura) | — | — |
| Toplu e-fatura | Se, Do, iC | 4 | — | — | Eksik (tekil kesim) (D) | 1 | MVP'ye ekle — seçili siparişlere toplu kes; iş kuyruğu var |
| Fazla satış koruması | — | 5 | — | — | MVP (`oversold`) | — | — |

### 4.4 İade, müşteri, iletişim

| Özellik | Kimde | Önem | TY | N11 | Bizde | Efor | Öneri — gerekçe |
|---|---|---|---|---|---|---|---|
| İade talebi görme + onay | Se, Ti, iC | 5 | ✅ | ✅ | MVP (T-P8) | — | — |
| İade reddi (gerekçe + dosya) | iC | 3 | ✅ | ✅ (D) | Sonra | 1–2 | Sonraki faz — dosya yükleme ve sebep kodları |
| Soru-cevap panelden | Ti, iC, Se (Shopify uyg.) | 4 | ✅ | ✅ | Sonra | 2–3 | **MVP'ye ekle** — cevap süresi mağaza puanını etkiler; `product-qa` ekranı ve bildirimi yeniden kullanılır |
| Hazır cevap şablonu / yapay zekâ cevap taslağı | — | 3 | — | — | Eksik (`ai` çekirdeği var) | 1 | Sonraki faz — "taslak yaz" tek düğme (yapay zekâ sade arayüz kuralı) |
| Ürün yorumları | — | 2 | ❌ | ❌ | — | — | Yapma — API yok |
| Satıcı–müşteri mesajlaşma | — | 2 | ⚠️ yalnız soru | ⚠️ | — | — | Yapma — sorular dışında uç yok |

### 4.5 Kampanya, reklam, finans, rapor

| Özellik | Kimde | Önem | TY | N11 | Bizde | Efor | Öneri — gerekçe |
|---|---|---|---|---|---|---|---|
| Pazaryeri kampanyasına katılım | Do (tanıtımda) | 3 | ❌ | ❌ | — | — | Yapma — API yok; Do'nunki büyük olasılıkla fiyat/indirim gönderimi (D) |
| Reklam yönetimi | yok | 3 | ❌ | ❌ | — | — | Yapma — §1; Amazon Ads API Amazon kanalıyla değerlendirilir |
| Hakediş/ödeme takibi | Ti, Bf, Do, Se | 5 | ✅ | ❌ (D) | Sonra | 2–3 | **MVP'ye ekle (yalnız Trendyol, salt okuma)** — satıcının en çok sorduğu "param ne zaman, ne kesildi" |
| Sipariş bazında komisyon + kâr | Se, Do, Ti | 5 | ✅ hakediş + kargo faturası | ❌ | Eksik | 2–3 | Sonraki faz (ilk) — hakedişin üstüne; ürün maliyeti alanı gerekir (D: platformda var mı) |
| Kanal/ürün kârlılık raporu | Se, Do | 4 | ✅ (dolaylı) | ❌ | Eksik | 2 | Sonraki faz — reklam/kesinti kalemleri dahil |
| Komisyon mutabakatı (beklenen ↔ kesilen) | Bf, iC (komisyon raporu) | 3 | ✅ | ❌ | Eksik | 1–2 | Sonraki faz — fark varsa sorun listesine düşer |
| Muhasebe/ERP bağlantısı | Se, SM, Do, En | 3 | — | — | Platform (Paraşüt, `accounting`, dışa aktarım) | 5+/ERP | Yapma (şimdilik) — Logo/Mikro/Nebim segment çıkınca (docs/20) |

### 4.6 Hesap, kullanıcı, izleme

| Özellik | Kimde | Önem | TY | N11 | Bizde | Efor | Öneri — gerekçe |
|---|---|---|---|---|---|---|---|
| Sorun listesi, gruplu bildirim, e-posta | Se (bildirim) | 5 | — | — | MVP (§3) | — | Rakiplerden ileride: pazaryeri metni aynen + tek tıkla yeniden dene |
| Çok kullanıcı, rol | Se (tüm paketlerde) | 4 | — | — | Platform (`staff-roles`); kanal yetkisi (D) | 0.5 | MVP'ye ekle — "pazaryeri" izni: bağlantı/anahtar yalnız sahip |
| Denetim kaydı | — | 3 | — | — | Platform (`audit-log`) | 0.5 | MVP'ye ekle — kural, anahtar, duraklatma değişiklikleri kayda |
| Mobil uygulama | Se, Do | 3 | — | — | Eksik (panel duyarlı (D)) | 10+ | adr/0094: önce panel PWA + personel push (bu notla aynı yön); sahip isteğiyle sonra App Store/Play kabuğu |
| Eşitleme sağlığı, son eşitleme yaşı | — | 4 | — | — | MVP (§3) | — | — |
| Çoklu mağaza (aynı kanalda 2 hesap) | En, SM | 2 | ✅ | ✅ | Bilinçli sınır (tek hesap) | 3 | Yapma (şimdilik) — talep gelirse |

## 5. Öneri özeti

### 5.1 MVP'ye eklenecekler (toplam ~8–11 iş günü; hepsi mevcut modülü yeniden kullanır)

| # | İş | Efor | PR'a yeri |
|---|---|---|---|
| 1 | **Trendyol soru-cevap** (çek, cevapla, bildirim; N11 S1 doğrulamasından sonra) | 2–3 | T-P8'den sonra T-P9 |
| 2 | **Hakediş/ödeme görünümü** (Trendyol, salt okuma, sipariş satırında komisyon) | 2–3 | T-P9 |
| 3 | **Pazaryeri siparişleri toplu etiket + toplama listesine** (Trendyol ortak etiket PDF'i toplu) | 1.5–2.5 | T-P7c |
| 4 | **Komisyon bilinçli fiyat önizlemesi** (kategori %, net kalan, zarar uyarısı) | 1 | T-P4 |
| 5 | Toplu e-fatura kesimi (seçili siparişler) | 1 | T-P7b |
| 6 | Gönderim öncesi görsel/zorunlu alan denetimi | 1 | T-P3 |
| 7 | Kanal → depo seçimi; "pazaryeri" yetkisi; denetim kaydı | 1–1.5 | S1 / T-P3 |

### 5.2 Sonraki faz (öncelik sırasıyla)

1. **Buybox izleme + bildirim** (Trendyol; 2 gün) → ardından alt sınırlı **fiyat robotu** (3–4 gün).
2. **Sipariş/ürün/kanal kâr raporu** (hakediş + kargo faturası + ürün maliyeti + reklam kesintileri; 4–5 gün).
3. **Pazaryerinden kataloğa ürün aktarma** (3–4 gün) — pazaryerinde başlamış satıcıyı siteye almanın yolu; `pazaryeri.md` §2'deki "kapsam dışı" kararı yeniden açılmalı.
4. **Kanala özel ad/açıklama/görsel** (2 gün), **zamanlı fiyatın kanala itilmesi** (1 gün), **Excel'de kanal kolonları** (1–2 gün).
5. **Barkod okutarak paketleme** (2–3 gün), **paket bölme** (2 gün), **iade reddi** (1–2 gün).
6. **Yapay zekâ ile eşleme önerisi** ve **soru cevap taslağı** (3–4 gün; `ai` çekirdeği).
7. **Tedarikçi XML + dropshipping** (5–7+ gün) — yalnız o segmentten müşteri gelirse.

### 5.3 Yapma

Reklam yönetimi ve kampanya katılımı (API yok), ürün yorumları (API yok), ayrı mobil uygulama (duyarlı panel yeter; 2026-12-11'den beri adr/0094 yönetir), ERP bağlayıcıları (segment yok), aynı kanalda çoklu hesap (talep yok).

## 6. Kararlar (2026-12-01, sahip özerk karar yetkisi verdi)

1. **MVP genişler:** 5.1'in ilk dördü (soru-cevap, hakediş/komisyon görünümü, anlaşmalı kargo etiketinin toplu etiket ve toplama listesine bağlanması, komisyon sonrası net ve zarar uyarısı) Trendyol MVP'sine girer; N11'de API'nin izin verdiği kadarı. Tahmin ~25–30 iş günü.
2. **Pazaryerinden ürün aktarma** sonraki fazın ilk işi: Trendyol'da zaten satan müşterinin kataloğunu elle girmesi kabul edilemez. Barkod eşleme MVP'de kalır.
3. **Ürün maliyeti:** kâr raporu fazında; alan yoksa o fazda katalog değişikliği olarak eklenir.
4. **Kanal başına aç/kapa ve ücretli eklenti:** her kanal kendi platform bayrağı `marketplaces.<channel>`; paket ya da üst panelde mağaza başına override ile açılır (adr/0012, adr/0061 mekanizması). Kapatma veri silmez (ADR 0092 askı kuralı). Eklentinin faturalanması (aboneliğe eklenti satırı) üst panel billing işi; Deniz'e not.

## 7. İster ayrıntıları (her özellik için)

> Amaç: sahibin "bunu düşündük mü" sorularını kodlamadan önce kapatmak. Kaynak: Trendyol resmi belge sayfaları (2026-12-01; uç adları parantezde), Google arama/Merchant politikaları, Ticari Reklam ve Haksız Ticari Uygulamalar Yönetmeliği değişikliği (RG 01.07.2026, sayı 33297), adr/0092 §5. N11 ayrıntıları S1'de doğrulanır (D).
> **Ortak kurallar (her satırda geçerli, tekrar yazılmadı):** (1) Her hata pazaryeri-standardi §3'ün dört şeyiyle görünür (gruplu zil, e-posta ayarı, Sorunlar satırı + pazaryeri metni aynen, yeniden dene); tabloda yalnız `trigger_type` adı ya da yeni olay yazılır. (2) Pazaryeri alıcısı müşteri hesabı olmaz, pazarlamaya/İYS'ye/dönüşüm API'lerine girmez (adr/0092 §5); bu yüzden pazaryeri verisi **vitrinde kişi verisi olarak hiç görünmez**. (3) Yetki: okuma "pazaryeri" izni, anahtar/bağlantı yalnız sahip; kural ve anahtar değişikliği `audit-log`'a. (4) Rakip sütunu §2 kısaltmalarıyla, yalnız tanıtım sayfasında gördüğümüz; yazmayanlar "?" sayılır.

### 7.1 MVP

| Özellik | Veri (gelen/giden), sıklık | Panelde · vitrinde | Birleştirme / çakışma kuralı | Bildirim · hukuk/KVKK/SEO | Rakip |
|---|---|---|---|---|---|
| Bağlantı | Giden: key, secret, satıcı no. Sağlık çağrısı bağlanırken + 30 dk'da bir (askıdaysa) | Bağlantı sekmesi; vitrinde yok | Kanal başına tek hesap | `credentials_invalid`, `access_forbidden` (5 hata + 15 dk eşiği). Sır zarfla, loga girmez | hepsi |
| Kategori/özellik/marka eşleme | Gelen: kategori ağacı, zorunlu özellik ve değerler; haftalık yenileme | Eşleme sekmesi; vitrinde yok | Bizim kategori/özellik tek kaynak; pazaryeri değeri yalnız eşleme tablosunda tutulur, kataloğumuza yazılmaz | `mapping_incomplete` (yeni zorunlu özellik). SEO etkisi yok (vitrin URL'si değişmez) | hepsi |
| Mevcut ilan eşleme | Gelen: barkod, `productMainId`, onay durumu, stok/fiyat (`filterApprovedProducts`); ilk bağlantıda + uzlaştırma | Ürünler sekmesi "eşleşmedi" filtresi | Barkod eşleşmesi; eşleşmeyen ilan dokunulmaz, kapatılmaz | Bilgi bildirimi yok, liste yeter | hepsi |
| Ürün gönderme (+ görsel/zorunlu alan ön denetimi) | Giden: ad, açıklama, görseller, özellikler, desi, KDV, barkod; elle "gönder" (toplu ≤1000); sonuç `batchRequestId` ile | Ürün × kanal rozeti (§3); ön denetim gönder düğmesinin yanında hata listesi | İçerik kendiliğinden gitmez; pazaryeri panelindeki içerik değişikliği ezilmez, "pazaryerinde farklı" rozeti | `listing_rejected`, `listing_needs_document`, `listing_delisted`. **SEO:** aynı açıklama Trendyol'da da yayında olur; Google kopya içerikte genelde güçlü alan adını seçer; sitede kanonik bizim, korunacaksa "kanala özel açıklama" (7.2) | hepsi |
| Stok | Giden: satılabilir − tampon (kanalın depoları); değişince + ≤30 dk uzlaştırma, her tur önce sipariş çekme | Ürünler sekmesinde gönderilen adet; vitrin stoğu değişmez | Tek kaynak bizim envanter; pazaryeri panelinde elle değişen stok ezilir (ilk bağlantıda onay metni) | `stock_price_failed`, `oversold` | hepsi |
| Kanal → depo seçimi | Ayar; sales channel ↔ stock location | Kurallar sekmesi; vitrinde yok | Depo birden fazla kanala bağlanabilir; toplam rezervasyon ortak | — | Do, iC |
| Fiyat (+ liste/indirimli, komisyon önizlemesi) | Giden: `salePrice`, `listPrice`; değişince + uzlaştırma. Komisyon %'si elle (kategori başına), sonra hakedişten öğrenilen gerçek oranla karşılaştırılır | Kurallar sekmesi: "120,00 ₺ → 138,90 ₺ · komisyon sonrası net 112,40 ₺"; net < maliyet ise kırmızı "zarar" | Bizim fiyat tek kaynak. **Üstü çizili fiyat kanal başına ayrı hesaplanır:** yönetmelik "bir satış kanalındaki fiyat diğer kanaldaki indirime esas alınamaz" diyor; `listPrice` bizim site fiyatından değil, **o kanala son 10 günde gönderdiğimiz en düşük fiyattan** türetilir, yoksa `listPrice = salePrice` gönderilir | `stock_price_failed`. **Hukuk:** indirim öncesi fiyat = son 10 gündeki en düşük (yönetmelik md. 14, 2026 değişikliği); bunun için kanal fiyat geçmişi gerekir (`price-history` kanal kırılımı ya da gönderim kaydı). Bizim sitedeki 30 gün kuralı daha sıkıdır, aykırı değil | hepsi; kanal ayrı referans fiyatı: ? |
| Sipariş alma | Gelen: paket, satırlar, barkod, adet, fiyat, indirimler, kargo bilgisi, alıcı ad/adres/telefon, fatura bilgisi (TCKN/VKN); webhook + 5–10 dk poll | Siparişler ekranı, kanal rozeti ve filtresi; vitrinde yok | Pazaryeri kaynak; Medusa siparişi kanalın sales channel'ıyla. Fiyat pazaryerinden gelir, bizde yeniden hesaplanmaz (altın kural 5'in istisnası değil: istemci değil, pazaryeri sözleşmesi) | `order_import_failed`, `oversold`, `import_gap`. **KVKK:** alıcı verisi yalnız yerine getirme amacıyla, sipariş saklama süresi; müşteri hesabı ve e-posta yok | hepsi |
| Sipariş yaşam döngüsü (+ toplu etiket, toplama listesi, toplu e-fatura) | Giden: Picking, Invoiced + fatura linki/dosyası, kargo no; gelen: ortak etiket (`createCommonLabel`/`getCommonLabel`), iptal, UnDelivered/Returned | Mevcut sipariş, toplu etiket ve toplama listesi ekranları; kanal sütunu | Kısmi gönderim yok; tedarik edilemedi satır/adet bazlı, ceza uyarısıyla. E-fatura bizim `einvoice` ile kesilir, pazaryerine link gider (Trendyol E-Faturam kullanılırsa ikisi birden kesilmez: kanal ayarı "faturayı kim keser") | `fulfillment_push_failed`, `ship_by_approaching`, `order_cancelled_after_pick` | hepsi; toplu etiket SM, Do, iC, Se |
| İade talebi + onay | Gelen: talep, satır, `customerClaimItemReason` (kod + ad), `customerNote`, durum, `autoAccepted`; 15 dk poll. Giden: onay (`approveClaimLineItems`) | Mevcut iade talepleri ekranı, kanal rozeti; müşteri notu ve pazaryeri nedeni aynen; vitrinde yok | **Neden eşlenir:** Trendyol müşteri kodları bizim `RETURN_REASONS`'a çevrilir (301→damaged, 351→wrong_item, 651/2043→not_as_described, 251/401/701/1651/2030/2042→changed_mind, 501/551→size_issue, 451→other); orijinal kod ve ad ayrıca saklanır (raporda kanal nedeni kaybolmaz). Stok iadesi bizim iade akışıyla, ürün depoya ulaşınca | `claim_new`. **Trendyol 48 saatte işlem görmeyen talebi kendisi kabul eder** (`autoAccepted`): talep bildirimi "kalan süre" ile, 24 sa kala ikinci uyarı (yeni olay `claim_deadline`) | Se, Ti, iC |
| Soru-cevap | Gelen: soru metni, tarih, ürün (`productMainId`, `webUrl`), maskeli ad (`showUserName`), `public`, durum; 15 dk poll (`getQuestionFilter`, sayfa ≤200). Giden: cevap metni 10–2000 karakter (`answerQuestion`); Trendyol cevabı inceleyip yayımlar, düzeltme ucu yok | Mevcut `product-qa` ekranında "Pazaryeri" sekmesi/filtresi, kanal rozeti, bekleme süresi; **vitrinde gösterilmez** | Cevap **yalnız bizim panelden ya da pazaryeri panelinden**; ikisinden de yazılabilir, bizdeki kayıt pazaryeri durumundan okunur (ANSWERED gelirse "pazaryerinde cevaplandı"). Pazaryeri sorusu vitrin soru-cevabımıza aktarılmaz: soruyu soran Trendyol kullanıcısıdır, bize izin vermedi, içerik pazaryerinin | Yeni olay `question_new` (gruplu), cevap REJECTED dönerse `question_answer_rejected` + Trendyol gerekçesi. Gönderilmeden önce cevapta telefon/e-posta/URL uyarısı (pazaryeri kuralları dışarı yönlendirmeyi yasaklar (D)). Ad maskeli gelir, saklanırken de maskeli | Ti, iC, Se |
| Hakediş/ödeme görünümü (Trendyol) | Gelen: işlem türü (Sale, Return, Discount, Coupon, Commission…, DeliveryFee), `commissionRate`, `commissionAmount`, `paymentDate`, sipariş no, barkod (`getSettlements`, 15 günlük pencere); Other Financials ve ödeme emri; günde bir + elle yenile | Sipariş detayında "pazaryeri kesintileri" kutusu; kanal sayfasında "gelecek ödemeler" listesi; vitrinde yok | Salt okuma; bizim muhasebe/fatura kaydına yazılmaz. Beklenen komisyon (önizleme %'si) ile gerçek fark ederse yalnız gösterilir (mutabakat 7.2) | Okuma 3 gün başarısızsa `sync_stalled`. Mali veri, kişi verisi değil | Ti, Bf, Do, Se |
| Yetki + denetim kaydı | — | Personel rolünde "pazaryeri" izni; denetim kaydı ekranı | — | — | Se (rol) |

### 7.2 Sonraki faz

| Özellik | Veri, sıklık | Panelde · vitrinde | Kural | Bildirim · hukuk/SEO | Rakip |
|---|---|---|---|---|---|
| Buybox izleme | Gelen: `buyboxOrder`, `buyboxPrice`, `hasMultipleSeller` (`getBuyboxInformation`, 10 barkod/çağrı, 1000 çağrı/dk); yayındaki ilanlar saatte bir | Ürünler sekmesinde "buybox: 1./3." sütunu, fark ₺; vitrinde yok | Salt okuma | Yeni olay `buybox_lost` (1. sıradan düşünce, gruplu) | Se, Do |
| Fiyat robotu | Buybox verisinden; saatte bir en fazla bir değişiklik | Ürün başına aç/kapa, alt sınır (zorunlu), hedef "buybox − x ₺" | Robot yalnız kanal fiyatını ezer, bizim site fiyatına dokunmaz; alt sınır altına asla; elle kanal fiyatı robotu o ürün için durdurur | Alt sınıra dayandığında bilgi. **Hukuk:** robotun inip çıkması 10 günlük referans fiyatını düşürür; robotlu üründe üstü çizili fiyat gönderilmez | Se, Do, iC |
| Kâr raporu (+ kargo faturası, komisyon mutabakatı) | Hakediş + `getCargoInvoiceItems` (gerçek desi/ücret) + ürün maliyeti (katalogda "Maliyet (TRY)" var) + Other Financials (reklam vb.); günlük | Rapor: sipariş/ürün/kanal kârı; vitrinde yok | Komisyon farkı > %0,5 ise Sorunlar'a "komisyon farkı" satırı | — | Se, Do, Ti; mutabakat Bf, iC |
| Pazaryerinden ürün aktarma | Gelen: ad, açıklama, görseller, özellikler, barkod, fiyat, stok; tek seferlik sihirbaz | Önizleme + seçerek aktar; ürünler **taslak** olarak gelir, vitrine sahip yayımlayınca çıkar | Barkod bizde varsa atlanır (üstüne yazmaz). Kategori ters eşleme önerisi | **SEO:** Trendyol açıklaması aynen sitede yayımlanırsa kopya içerik; taslak ekranında "açıklamayı yeniden yaz" (YZ) önerisi. Görsellerin hakkı satıcıdadır, Trendyol'un eklediği filigran/çerçeve varsa kullanılmaz (D) | SM, iC |
| Kanala özel ad/açıklama/görsel | Giden: kanal ezmesi alanları | Ürün düzenleme "Pazaryeri" sekmesi; vitrin hep ana içeriği gösterir | Ezme boşsa ana içerik; ana içerik değişince ezme dokunulmaz, "değişiklik var" rozeti | SEO artısı: site ile pazaryeri metni ayrışır | SM, Ti |
| Zamanlı fiyatın kanala itilmesi | Tarihli fiyat listesi başlayınca/bitince yeniden gönderim | Fiyat listesinde "kanallara da uygula" | Kanal kuralı liste fiyatı üstüne uygulanır | Hukuk: 10 gün kuralı (7.1 fiyat) | Ti |
| Excel'de kanal kolonları | Kanal fiyat ezmesi, durum, gönder işareti | Mevcut içe/dışa aktarım | Excel fiyat ezmesi = panel ezmesi | — | SM, Se, Do |
| Barkodla paketleme | Okutulan barkod ↔ sipariş satırı | Paketleme ekranı (klavye girişi) | Yanlış barkod paketi kapatmaz | — | Se |
| Paket bölme | Giden: bölme (TY, N11); gelen yeni packageId | Sipariş detayında "paketi böl" | `superseded_by`, aynı sipariş | — | iC |
| İade reddi | Giden: `claimIssueReasonId`, açıklama ≤500 karakter, dosya (pdf/jpeg) (`createClaimIssue`) | İade ekranında "reddet", ret nedeni listesi pazaryerinden (`getClaimIssueReasons`) | Bizim iade ret nedenimize değil, pazaryeri ret listesine bağlanır | Ret sonrası Trendyol analize gönderebilir; sonuç durumu çekilir. Tüketici hukuku: cayma hakkı içinde ret yalnız istisnalarda (kullanılmış, hijyen) | iC |
| YZ eşleme önerisi / soru cevap taslağı | `ai` çekirdeği; ürün verisi ve soru metni | Eşleme satırında "öner", soru satırında "taslak yaz" (tek düğme) | Öneri onaysız kaydedilmez/gönderilmez | Soru metni YZ sağlayıcısına kişi verisi olmadan gider (ad gönderilmez) | En, iC |
| Set ürün, barkod üretme, döviz kuralı | Bileşen stokları; iç barkod; kur | Mevcut ürün ekranı | Set stoğu = bileşen minimumu; iç barkod GTIN değildir (pazaryeri kabulü (D)) | — | iC; döviz Do, iC, Se |

### 7.3 Yorumlar ve puanlar: **çekilmez, birleştirilmez** (karar)

- **API yok.** Trendyol ve N11 belgelerinde yorum/puan ucu yok (§3). Pazarda görülen "Trendyol yorumlarını siteye aktar" eklentileri (IdeaSoft'ta üçüncü taraf PeopleSay; Shopify'da yayından kalkmış bir uygulama; CollectAction) resmi uç olmadığı için büyük olasılıkla sayfa kazır; pazaryeri sözleşmesine aykırılık riski (D). İncelenen entegratörlerin hiçbirinde yerleşik değil.
- **Hukuk.** Yönetmelik değişikliği (RG 01.07.2026): yalnız malı satın alanlar değerlendirebilir; **satın almanın doğrulanamadığı mecradan** gelen değerlendirme yayımlanamaz; başka mecrada ilk yayımlanan yorum ancak o mecranın genel içerik ve puanını yansıtıyorsa kullanılabilir; olumlu/olumsuz ayrımı yapmadan en az bir yıl, nesnel sırayla gösterilir. Seçerek (yalnız 4–5 yıldız) aktarmak açık aykırılık; tümünü aktarmak da satın almayı bizim doğrulayamamamız yüzünden risklidir.
- **SEO.** Google: "Başka sitelerden yorum ya da puan toplamayın" (review snippet yönergesi); Merchant Center ürün puanları "başka kaynaktan aktarılan (syndicated) yorumu kabul etmez", satıcı kendisi toplamalı. Birleşik puan yapılandırılmış veride ceza/yıldız kaybı riskidir.
- **Bizde yapılacak olan:** kendi `product-reviews` modülümüz (satın alma doğrulamalı, `order_id`) tek kaynak. Pazaryeri siparişi bizim yorum davetimizi tetiklemez (alıcıya e-posta yok, adr/0092 §5); bu yüzden pazaryeri alıcısı bizim sitede de yorum yazamaz. Vitrinde "Trendyol'da 4,8 ★" gibi rozet de yok (aynı gerekçe + dış bağlantı ile müşteri kaçırma).

### 7.4 Bulunan yan etki ve açık soru

- **Pazaryeri satışları vitrindeki "Çok satan" rozetine ve rafına girer mi?** `workflows/storefront/best-sellers.ts` siparişin satış kanalına bakmıyor; pazaryeri siparişleri ödenmiş/tamamlanmış açılırsa sayıya girer. Satış gerçektir (aynı satıcı, aynı ürün), ama "bu sitede çok satan" algısı yaratır. **Öneri:** varsayılan **yalnız kendi vitrin satışları**; ayar "Pazaryeri satışlarını çok satanlara kat" (kapalı). Sahip kararı gerekir. Aynı soru panel gösterge tablosu için yok (orada kanal kırılımı zaten istenir).
- Fiyat: kanal referans fiyatı için gönderilen fiyat geçmişi tutulmalı (7.1); T-P4'e eklenir, karar değil.
- **T-P9 uygulandı (soru-cevap, hakediş, komisyon sonrası net):** sorular `product-qa` ekranında değil pazaryeri sayfasında "Sorular" sekmesinde (kanal sayfası tek yer; vitrin soru-cevabına hiç karışmaz). Hakediş "Hakediş" sekmesinde (dönem, toplamlar, sipariş satırları); sipariş detayındaki "pazaryeri kesintileri" kutusu ve Other Financials/ödeme emri sonraki iş. Komisyon %'si elle girilmez: ekstrenin son `Sale` satırından, yoksa son sipariş satırından öğrenilir; maliyet `variant_extension.cost`. Yanıt ve hakediş yazma/yenileme yalnız sahip/yönetici (operasyon rolüne açmak ayrı karar). **F16'da gerçek hesapla doğrulanacak:** soru durum kelimeleri ve `rejectedAnswer.reason`, soru penceresinin 2 hafta sınırı, `userName`'in maskeli gelip gelmediği, yanıtın 10–2000 karakter sınırı ve reddedilmiş soruya yeniden yanıt; ekstre alan adları (`sellerRevenue`, `shipmentPackageId`), 15 günlük pencere, `size` 1000, hangi `transactionType`'ların gerektiği; `qna`/`finance` oran sınırları.

# Mağaza liste metinleri: Quant Ticaret Panel

> adr/0094 2. aşama. Metinler App Store Connect ve Play Console alanlarına olduğu gibi yapıştırılır. Birincil dil Türkçe, ikincil İngilizce.
> Ses: satış sitemizle aynı (`docs/gecis/qticaret-site`): "sen" diye hitap, kısa cümle, olmayan özellik yazılmaz.
> Sayımlar karakter (Unicode kod noktası) cinsindendir; App Store anahtar kelimeleri **bayt** (UTF-8) ile sınırlıdır, Türkçe harfler (ç, ğ, ı, ö, ş, ü) ikişer bayt sayılır. Sayımlar `docs/uygulama-magazasi/` içindeki metin bloklarından betikle çıkarıldı (2026-12-11).

## Yazım kuralları (inceleme için önemli)

- Uygulamada ve metinlerde **satın alma, paket yükseltme, kredi alma çağrısı yok** (Apple 3.1.1/3.1.3, Google Payments politikası). Metin "Quant Ticaret altyapısını kullanan mağazalar içindir" der; "mağaza aç", "ücretsiz dene", fiyat yazmaz.
- "Mağaza aç / kaydol" bağlantısı yok: hesabı mağaza sahibi açar (personel daveti web panelinden). Bu, iki mağazanın hesap silme kurallarında da işimize gelir (bkz. `google-veri-guvenligi.md`).
- Rakip ya da başka platform adı (Shopify, ikas vb.) anahtar kelimeye yazılmaz (Apple 2.3.7).
- Ad, alt başlık ve anahtar kelimede fiyat ya da "en iyi", "1 numara" gibi ifade yok.

---

## App Store (iOS)

### Türkçe (birincil)

**Ad** (sınır 30) — 19 karakter

```text
Quant Ticaret Panel
```

**Alt başlık** (sınır 30) — 25 karakter, 28 bayt

```text
Mağazanı telefondan yönet
```

**Tanıtım metni** (sınır 170; sürüm göndermeden değiştirilebilir) — 138 karakter

```text
Yeni sipariş, iptal, iade talebi ve azalan stok anında telefonunda. Siparişi hazırla, kargoya ver; fiyatı ve stoğu tek dokunuşla güncelle.
```

**Anahtar kelimeler** (sınır 100 bayt, virgülle, boşluksuz; addaki "quant", "ticaret", "panel" tekrar yazılmaz) — 87 karakter, 95 bayt

```text
e-ticaret,sipariş,mağaza,stok,kargo,barkod,satış,ürün,iade,yönetim,bildirim,özet,fatura
```

**Açıklama** (sınır 4000) — 1.646 karakter

```text
Quant Ticaret Panel, Quant Ticaret altyapısını kullanan mağazaların yönetim uygulamasıdır. Bilgisayar başında olmadığında da mağazan cebinde: siparişi işler, stoğu ve fiyatı düzeltir, günün nasıl geçtiğini görürsün.

ANINDA HABER
Yeni sipariş, sipariş iptali, iade talebi ve azalan stok telefonuna bildirim olarak gelir. Bildirime dokununca ilgili sayfa açılır. Hangi bildirimi alacağını cihaz başına sen seçersin. Bildirimde müşterinin adı, adresi ya da telefonu yazmaz; yalnız sipariş numarası ve tutar.

SİPARİŞLER
Siparişi hazırla, kargoya ver, takip numarasını gir. İade talebini incele, onayla; gerekirse siparişi iptal et. Sıradaki adım her sipariş sayfasında altta hazır durur.

ÜRÜN, STOK VE FİYAT
Ürünü ara, stoğu ve fiyatı hızlıca güncelle. Kamerayla barkodu okut, ürün anında açılsın; depoda sayım yaparken elin serbest kalsın.

GÜNLÜK ÖZET
Bugünün satışı, sipariş sayısı ve bekleyen işler tek ekranda.

MÜŞTERİLER VE MESAJLAR
Müşterinin siparişlerini ve bilgilerini gör, iletişim formundan gelen mesajları oku, e-postayla yanıtla.

GÜVENLİ GİRİŞ
E-postana gelen tek kullanımlık kodla mağazanı bulursun; ardından şifren ve iki adımlı doğrulama kodunla girersin. Birden çok mağazada çalışıyorsan hepsi uygulamada kayıtlı kalır. Face ID ile uygulamayı kilitleyebilirsin. Oturum bilgilerin yalnız cihazının güvenli anahtar zincirinde saklanır.

KİMLER İÇİN
Uygulama, mağazası Quant Ticaret altyapısında çalışan işletmeler ve onların ekipleri içindir. Hesabını mağaza sahibi açar; yetkin, mağazada sana verilen role göre belirlenir. Uygulamada reklam yok, seni izleyen bir araç yok.

Mağazan ayrı sunucuda, yalnız senin. Uygulama da öyle.
```

**Bu sürümdeki yenilikler** (sınır 4000) — 130 karakter

```text
İlk sürüm: siparişler, ürün, stok ve fiyat düzenleme, barkod okuma, günlük özet, anlık bildirimler ve Face ID ile uygulama kilidi.
```

**Diğer alanlar**

| Alan | Değer |
|---|---|
| Birincil kategori | İş (Business) |
| İkincil kategori | Verimlilik (Productivity) |
| Destek URL'si | `https://[SİTE]/uygulama/destek` (`destek.md`'nin yayımlandığı adres) |
| Pazarlama URL'si (isteğe bağlı) | `https://[SİTE]` |
| Gizlilik politikası URL'si | `https://[SİTE]/uygulama/gizlilik` (`gizlilik-politikasi.md`) |
| Telif hakkı | `2026 [GELİŞTİRİCİ ADI SOYADI]` (bireysel hesap: satıcı adı kişinin adıdır) |
| Yaş sınıflandırması | Anketteki her soruya "Hayır/Yok" → en düşük sınıf (4+) |
| Fiyat | Ücretsiz; uygulama içi satın alma yok |
| Bulunabilirlik | Yalnız Türkiye (önerilen; bkz. `gonderim-adimlari.md` §AB tacir bilgisi) |

### English (secondary)

**Name** (limit 30) — 19 characters

```text
Quant Ticaret Panel
```

**Subtitle** (limit 30) — 29 characters

```text
Run your shop from your phone
```

**Promotional text** (limit 170) — 142 characters

```text
New orders, cancellations, return requests and low stock reach your phone instantly. Pack and ship orders, update stock and prices with a tap.
```

**Keywords** (limit 100 bytes) — 89 characters, 89 bytes

```text
ecommerce,orders,shop,store,inventory,stock,shipping,barcode,sales,returns,admin,merchant
```

**Description** (limit 4000) — 1.615 characters

```text
Quant Ticaret Panel is the admin app for shops that run on the Quant Ticaret e-commerce platform. When you're away from your desk, your shop is in your pocket: process orders, fix stock and prices, and see how the day is going.

INSTANT ALERTS
New orders, cancellations, return requests and low stock arrive as notifications. Tap one and the right page opens. You choose which alerts each device gets. Alerts never show a customer's name, address or phone number; only the order number and amount.

ORDERS
Pack orders, hand them to the carrier and add tracking numbers. Review and approve return requests, or cancel an order when needed. The next step is always waiting at the bottom of the order page.

PRODUCTS, STOCK AND PRICES
Search a product and update its stock or price in seconds. Scan a barcode with the camera to open the product right away, handy during a stock count.

DAILY SUMMARY
Today's sales, order count and pending tasks on one screen.

CUSTOMERS AND MESSAGES
See a customer's orders and details, read messages from your contact form and reply by email.

SECURE SIGN-IN
A one-time code sent to your email finds your shop; then you sign in with your password and two-step verification code. If you work for more than one shop, they all stay saved in the app. Lock the app with Face ID. Your session keys are stored only in your device's secure keychain.

WHO IT'S FOR
The app is for businesses whose shop runs on Quant Ticaret, and their teams. Your account is created by the shop owner; what you can do depends on the role you were given. No ads, no tracking.

The app is in Turkish and English.
```

**What's New** (limit 4000) — 126 characters

```text
First release: orders, product, stock and price editing, barcode scanning, daily summary, instant alerts and Face ID app lock.
```

---

## Google Play (Android)

### Türkçe (varsayılan dil: tr-TR)

**Uygulama adı** (sınır 30) — 19 karakter

```text
Quant Ticaret Panel
```

**Kısa açıklama** (sınır 80) — 80 karakter (sınırda; ekleme yapılmaz)

```text
Siparişi, stoğu ve fiyatı telefondan yönet; yeni siparişten anında haberin olsun
```

**Tam açıklama** (sınır 4000) — 1.374 karakter

```text
Quant Ticaret Panel, Quant Ticaret altyapısını kullanan mağazaların yönetim uygulamasıdır. Bilgisayar başında olmadığında da siparişi işler, stoğu ve fiyatı düzeltir, günün nasıl geçtiğini görürsün.

Anında haber
Yeni sipariş, sipariş iptali, iade talebi ve azalan stok telefonuna bildirim olarak gelir; dokununca ilgili sayfa açılır. Hangi bildirimi alacağını cihaz başına seçersin. Bildirimde müşterinin adı, adresi ya da telefonu yazmaz.

Siparişler
Siparişi hazırla, kargoya ver, takip numarasını gir. İade talebini onayla, gerekirse siparişi iptal et.

Ürün, stok ve fiyat
Ürünü ara, stoğu ve fiyatı hızlıca güncelle. Kamerayla barkodu okut, ürün anında açılsın.

Günlük özet
Bugünün satışı, sipariş sayısı ve bekleyen işler tek ekranda.

Müşteriler ve mesajlar
Müşterinin siparişlerini gör, iletişim formundan gelen mesajları oku, e-postayla yanıtla.

Güvenli giriş
E-postana gelen tek kullanımlık kodla mağazanı bulursun, sonra şifren ve iki adımlı doğrulama kodunla girersin. Birden çok mağazada çalışıyorsan hepsi kayıtlı kalır. Uygulamayı parmak izi ya da yüz tanıma ile kilitleyebilirsin. Oturum bilgilerin yalnız cihazının güvenli anahtar deposunda saklanır.

Kimler için
Uygulama, mağazası Quant Ticaret altyapısında çalışan işletmeler ve ekipleri içindir. Hesabını mağaza sahibi açar; yetkin, mağazada sana verilen role göre belirlenir. Reklam yok, izleme yok.
```

**Diğer alanlar**

| Alan | Değer |
|---|---|
| Uygulama mı oyun mu | Uygulama |
| Kategori | İş (Business) |
| Etiketler | Yönetim, e-ticaret, envanter (Play'in önerdiği listeden en yakınları) |
| Ücretsiz / ücretli | Ücretsiz (sonradan ücretliye çevrilemez; doğru) |
| Reklam içeriyor mu | Hayır |
| Hedef kitle | 18 yaş ve üstü |
| İçerik derecelendirmesi (IARC) | Kategori "Yardımcı program, verimlilik, iletişim veya diğer"; şiddet, cinsellik, kumar, kullanıcılar arası etkileşim: hayır → en düşük derece |
| E-posta | `[DESTEK E-POSTA]` (Play'de herkese açık görünür) |
| Web sitesi | `https://[SİTE]` |
| Gizlilik politikası | `https://[SİTE]/uygulama/gizlilik` |
| Ülkeler | Türkiye (açılışta) |

### English (en-US)

**App name** (limit 30) — 19 characters

```text
Quant Ticaret Panel
```

**Short description** (limit 80) — 79 characters

```text
Manage orders, stock and prices from your phone; hear about new orders at once.
```

**Full description** (limit 4000) — 1.408 characters

```text
Quant Ticaret Panel is the admin app for shops that run on the Quant Ticaret e-commerce platform. Away from your desk, you can still process orders, fix stock and prices, and see how the day is going.

Instant alerts
New orders, cancellations, return requests and low stock arrive as notifications; tap one and the right page opens. You choose which alerts each device gets. Alerts never show a customer's name, address or phone number.

Orders
Pack orders, hand them to the carrier and add tracking numbers. Approve return requests, or cancel an order when needed.

Products, stock and prices
Search a product and update its stock or price in seconds. Scan a barcode with the camera to open the product right away.

Daily summary
Today's sales, order count and pending tasks on one screen.

Customers and messages
See a customer's orders, read messages from your contact form and reply by email.

Secure sign-in
A one-time code sent to your email finds your shop; then you sign in with your password and two-step verification code. If you work for more than one shop, they all stay saved. Lock the app with your fingerprint or face. Your session keys are stored only in your device's secure keystore.

Who it's for
The app is for businesses whose shop runs on Quant Ticaret, and their teams. Your account is created by the shop owner; what you can do depends on the role you were given. No ads, no tracking.
```

---

## Sahibin kararı / doğrulanacaklar

1. **İngilizce alt başlık sınıra yakın:** "Run your shop from your phone" 29 karakter; daha kısası gerekirse "Run your shop on the go" (23).
2. **"Müşteriler ve mesajlar":** yanıt bugün `mailto:` ile e-posta uygulamasında yazılıyor (adr/0094 kapsam dışı: canlı yazışma yok). Metin bunu "e-postayla yanıtla" diye söylüyor; panelde yazışma gelirse metin güncellenir.
3. **Barkod:** metin "barkodu okut, ürün açılsın" diyor; uygulama ilk sürümde kamerayla barkod aramasını içermiyorsa bu cümle ve ekran görüntüsü çıkarılır (Apple 2.3.1: olmayan özellik yazılmaz).
4. **Face ID / biyometrik kilit** isteğe bağlıdır; ilk sürüme girmezse "Yenilikler" ve "Güvenli giriş" paragrafından çıkarılır.

## Kaynaklar

- App Store Connect, ad ve alt başlık (en az 2, en çok 30 karakter): <https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/>
- App Store Connect, tanıtım metni (170), açıklama (4000), anahtar kelime (100 bayt), yenilikler (4000): <https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information>
- App Review Guidelines (2.3.7 meta veri, 3.1.1, 3.1.3): <https://developer.apple.com/app-store/review/guidelines/>
- Play Console, uygulama adı (30) ve tam açıklama (4000): <https://support.google.com/googleplay/android-developer/answer/9859152>
- Play Console, kısa açıklama (80) ve görsel varlıklar: <https://support.google.com/googleplay/android-developer/answer/9866151>
- Play meta veri politikası (anahtar kelime doldurma yasak): <https://support.google.com/googleplay/android-developer/answer/9898842>

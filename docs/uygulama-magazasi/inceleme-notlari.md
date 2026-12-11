# İnceleme notları (App Review / Play sign-in details)

> App Store Connect → sürüm sayfası → **App Review Information** (oturum açma bilgisi + Notes + ek dosya) ve Play Console → **Uygulama içeriği → Giriş bilgileri (Sign-in details, eski adı "Uygulama erişimi")** alanlarına girilecek metinler. Bu dosyada **gerçek kimlik bilgisi yoktur**; köşeli parantezli yerler gönderim günü App Store Connect / Play Console alanlarına doğrudan yazılır, depoya yazılmaz.
> İnceleyiciler İngilizce okur: notlar İngilizcedir, açıklamaları Türkçe.

## 1. İnceleyicinin girişi

Giriş tek ekrandır (adr/0094 Ek 2026-12-11b): **e-posta + şifre**. Şifre yalnız bir mağazada tutuyorsa uygulama hiçbir şey sormadan o mağazaya girer; birden çok mağazada tutuyorsa hangisi diye sorar; o mağazada 2FA açıksa kodu sorar. E-posta kodu adımı ve onun için kurulan sabit inceleme kodu düzeneği (`APP_REVIEW_*`) kaldırıldı: inceleyici her kullanıcı gibi e-posta ve şifreyle girer.

- İnceleme hesabı (`appreview@[ALAN ADI]`) **yalnız demo mağazanın** personelidir; böylece şifre tek mağazada tutar, uygulama doğrudan demo mağazaya girer.
- Hesapta 2FA kurulu değildir ve demo mağazada ekip 2FA zorunluluğu kapalıdır (aşağıdaki tablo). Google'ın "2FA ya da tek kullanımlık kodu atlayan, tekrar kullanılabilir giriş bilgisi" şartı böylece doğrudan karşılanır; ayrı posta kutusu gerekmez.
- Hız sınırları ve mağazanın kilitleme kuralları herkesle aynıdır; inceleyici yanlış şifreyi art arda denerse hesap kısa süre kilitlenebilir (Notes'ta şifre tam yazılır).

## 2. Demo mağaza ve inceleme hesabı hazırlığı

| Ne | Değer / kural |
|---|---|
| Mağaza | Canlı platformda ayrı bir mağaza: `[DEMO MAĞAZA ADI]` (ör. "Demo Atölye"), mağaza kodu `[KOD]`. Gerçek bir mağazanın kopyası değil. |
| Veri | Sahte katalog (`seed:demo` ya da örnek katalog), 15–20 sahte sipariş (farklı durumlarda: yeni, hazırlanıyor, kargoda, iade talebi, iptal), sahte müşteriler ("Ayşe Örnek", "Mehmet Deneme"), hayalî adres ve `0555 000 00 00` gibi telefonlar. **Gerçek kişi verisi yok** (KVKK; inceleyiciler ABD'de). |
| Personel hesabı | E-posta `appreview@[ALAN ADI]`, rol: sahibe yakın tam yetkili rol (siparişi kargoya verme, iade, iptal, ürün düzenleme görünsün); güçlü ve yalnız bu hesaba ait şifre. |
| 2FA | Demo mağazada ekip 2FA zorunluluğu **kapalı**, inceleme hesabında 2FA kurulmamış. (Açık kalırsa TOTP sırrı paylaşmak gerekir; yapılmaz.) Hassas işlemlerde yeniden doğrulama şifreyle yapılır. |
| Ödeme ve kargo | Demo mağazada gerçek ödeme sağlayıcısı ve gerçek kargo hesabı bağlı değil. Vitrinde yalnız "Havale/EFT" açık: inceleyici sipariş verip "yeni sipariş" bildirimini görebilir, para hareketi olmaz. Kargo için sahte/elle takip numarası. |
| Bildirim | "Deneme bildirimi gönder" (Ayarlar → Güvenlik → Bildirimler) çalışır olmalı: FCM ve APNs anahtarları canlı ortamda girili. |
| Barkod | Bir demo ürüne EAN-13 barkodu tanımla; barkodun görselini (PNG) App Review'a ek dosya olarak yükle ve Play talimatında görsel bağlantısını ver. |
| Sıfırlama | İnceleme öncesi demo verisi yenilenir (iptal edilen siparişler, değişen stoklar). İleride gecelik sıfırlama işi düşünülebilir (ayrı iş). |
| Satın alma ekranları | Uygulama derlemesinde e-posta kredisi, yapay zekâ kredisi ve paket yükseltme gibi **satın alma ve satın almaya çağıran her ekran ve bağlantı gizli** olmalı (bkz. §4 ve `gonderim-adimlari.md` §0). İnceleme hesabıyla gezilerek doğrulanır. |

## 3. App Store: App Review Information

**Sign-in required:** Yes
**User name:** `appreview@[ALAN ADI]` · **Password:** `[ŞİFRE — yalnız App Store Connect'e yazılır]`
**Contact:** `[AD SOYAD]`, `[TELEFON]`, `[E-POSTA]`
**Attachment:** demo ürün barkodu (PNG)

**Notes** (İngilizce):

```text
Quant Ticaret Panel is the admin app for merchants whose online shop runs on our Quant Ticaret e-commerce platform. Shop owners and their staff use it to process orders, edit products, stock and prices, and get order alerts. It is not a consumer shopping app.

HOW TO SIGN IN (demo shop with fictional data)
Enter the email and password from the sign-in fields on the first screen. This account works only for the demo shop "[DEMO SHOP NAME]", so the app opens it directly. Two-step verification is turned off for this demo account.

WHAT TO TRY
- Orders: open a "new" order, tap the next step at the bottom to pack and ship it (enter any tracking number). Approve the pending return request; cancel an order.
- Products: search a product, change its stock or price.
- Barcode: in product search tap the camera icon and scan the attached barcode image (product "[DEMO PRODUCT]").
- Notifications: Settings > Security > Notifications > turn on this device, then "Send test notification". You can also place an order on the demo storefront [DEMO STOREFRONT URL] with "Bank transfer" (no real payment) to receive a "New order" alert.
- App lock: Settings > Security > Face ID lock.

NATIVE FEATURES (Guideline 4.2)
The app ships the panel's code inside the binary (it does not load a remote website) and adds native capabilities: push notifications via APNs for new orders, cancellations, return requests and low stock, with per-device alert groups and deep links to the right screen; camera barcode scanning for products; Face ID app lock with session keys stored in the Keychain.

ONE APP FOR ALL MERCHANTS (Guideline 4.2.6)
This is a single app published by the platform provider. Merchants do not get their own branded copies; each user signs in with their email and password and the app opens the shop (or lets them pick among the shops) that account works for, as in the "picker" model the guideline allows.

NO PURCHASES (Guideline 3.1)
The app contains no purchases, subscriptions or links to buy anything. Merchants' platform plans are contracted directly with businesses outside the app (3.1.3(c)). Customers' purchases of physical goods happen on each merchant's own web storefront, not in this app (3.1.3(e)).

ACCOUNTS
Accounts are not created in the app; the shop owner invites staff from the web panel. Account deletion requests: [SUPPORT URL]#hesap-silme.
```

> Gönderim günü köşeli parantezler doldurulur; şifreler yalnız App Store Connect alanlarına yazılır.

## 4. Yönerge gerekçeleri (Türkçe özet; ret gelirse yanıtın temeli)

- **4.2 Asgari işlevsellik (yeniden paketlenmiş web sitesi değil):** panel kodu uygulamanın içine gömülüdür (Capacitor; uzak adres açan `server.url` yolu bilerek elendi, adr/0094 §9). Yerel özellikler: APNs/FCM push (yeni sipariş, iptal, iade talebi, düşük stok; cihaz başına grup seçimi, bildirime dokununca ilgili ekran), kamerayla barkod okuma, Face ID kilidi ve Keychain'de oturum anahtarı. Ret gelirse Resolution Center'da bu üç özellik ekran kaydıyla gösterilir.
- **4.2.6 Şablon / uygulama üretme hizmeti:** her mağazaya ayrı markalı uygulama yayımlamıyoruz (adr/0094 kapsam dışı); tek ikili, kullanıcı mağazasını seçer. Yönerge bu "picker" modelini açıkça kabul eder. Yayıncı içeriğin ve hizmetin sağlayıcısıdır (platform).
- **3.1.1 / 3.1.3 Satın alma:** uygulamada hiçbir satın alma, abonelik ya da dışarıda satın almaya çağıran düğme/bağlantı yok. Türkiye vitrininde dış satın alma bağlantısı yasak olduğu için web panelindeki kredi ve paket ekranları uygulama derlemesinde gizlenir. Platform aboneliği işletmelere doğrudan satılır (3.1.3(c) kurumsal hizmetler). Mağazaların fiziksel ürün satışı web vitrininde olur (3.1.3(e)); uygulamada tüketici alışverişi yok.
- **5.1.1(v) Hesap silme:** uygulamada hesap açılmadığı için zorunlu değil; yine de destek sayfasında silme talebi yolu var.
- **4.8 Giriş servisleri:** üçüncü taraf/sosyal giriş yok; yalnız mağazanın kendi hesap sistemi (iş uygulaması istisnası da geçerli).
- **2.1 Uygulama bütünlüğü:** inceleme süresince arka uç açık, demo mağaza dolu, bildirim anahtarları girili olmalı.

## 5. Google Play: Giriş bilgileri (Sign-in details)

**Seçim:** "Tüm işlevler veya bazı işlevler kısıtlı" → **Talimat ekle**:

| Alan | Değer |
|---|---|
| Ad | `Demo shop reviewer` |
| Kullanıcı adı / e-posta | `appreview@[ALAN ADI]` |
| Şifre | `[ŞİFRE — yalnız Play Console'a]` |
| Başka bilgi gerekiyor mu | Evet (aşağıdaki metin) |

```text
Enter the email and password above on the first screen; the app opens the demo shop "[DEMO SHOP NAME]" directly. Two-step verification is off for this demo account. All data in the demo shop is fictional. Test notification: Settings > Security > Notifications > Send test notification. Barcode sample: [BARCODE IMAGE URL]. The app has no purchases.
```

> Play Console bu alanda karakter sınırı gösterir; metin 500 karakterin altındadır.
> Kapalı test ve üretim erişimi başvurusunda Google aynı hesabı kullanır; test boyunca hesap açık kalır.

## Kaynaklar

- App Review Guidelines (2.1 demo hesabı ve demo modu, 3.1.1, 3.1.3(c), 3.1.3(e), 4.2, 4.2.6, 4.8, 5.1.1(v)): <https://developer.apple.com/app-store/review/guidelines/>
- Apple, eksiksiz inceleme için bilgi sağlama: <https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review>
- Google Play, Payments politikası (dijital ürünlerde Play Faturalandırma, dış ödemeye yönlendirme yasağı): <https://support.google.com/googleplay/android-developer/answer/9858738>
- Google Play, inceleme için giriş bilgisi şartları (her zaman erişilebilir, tekrar kullanılabilir, konumdan bağımsız; 2FA ve tek kullanımlık kodu atlayan giriş bilgisi; barkod/QR statik bağlantı olarak): <https://support.google.com/googleplay/android-developer/answer/15748846>
- Google Play, uygulamayı incelemeye hazırlama ("Any other instructions" alanı, en çok beş talimat): <https://support.google.com/googleplay/android-developer/answer/9859455>
- İç kaynaklar: adr/0094 §9 ve Ek §3, §5, §7.

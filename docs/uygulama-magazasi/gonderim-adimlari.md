# Gönderim adımları: App Store ve Google Play

> Sahip için adım adım. Uygulama sahibin **bireysel** Apple Developer ve Google Play geliştirici hesaplarından yayımlanır (adr/0094 Ek §1.4): mağazada satıcı/geliştirici adı olarak kişinin adı görünür.
> Kimlikler: iOS bundle ID ve Android paket adı **`com.quantdijital.panel`** (ikisi de sonradan değiştirilemez). Uygulama adı "Quant Ticaret Panel".
> **Sırlar** (APNs `.p8` anahtarı, Android yükleme anahtarı, Firebase hizmet hesabı JSON'u, posta kutusu ve inceleme şifreleri) depoya, loga, ekran görüntüsüne girmez; parola yöneticisinde ve yedeğinde durur.

## 0. Gönderimden önce uygulamada olması gerekenler

Bunlar bu PR'ın kapsamı dışındadır (kabuk, merkezi API istemcisi ve push ayrı PR'lar; adr/0094 Ek giriş notu); burada yalnız mağaza şartı olarak listelenir.

1. **Satın alma ekranları gizli.** Web panelindeki e-posta kredisi satın alma (`features/email-credits`), yapay zekâ kredisi ve paket/yükseltme ekranları ile bunlara götüren her düğme ve bağlantı uygulama derlemesinde görünmez. Neden: Apple 3.1.1 dijital hizmet satışında uygulama içi satın alma ister ve Türkiye vitrininde dışarıda satın almaya yönlendiren düğme/bağlantıyı yasaklar; Google Payments politikası da "bulut yazılımı ve hizmetleri" için Play Faturalandırma ister ve başka ödeme yoluna yönlendirmeyi yasaklar. Bakiye göstermek serbesttir, "satın al" yok.
2. **Kayıt / mağaza açma bağlantısı yok.** Hesabı mağaza açar. (Olursa Google'da uygulama içi hesap silme zorunlu olur.)
3. **Uygulamada "Hesabımı sil" bağlantısı** (Ayarlar) destek sayfasının `#hesap-silme` bölümüne gider (öneri).
4. **iOS `Info.plist`:** `NSCameraUsageDescription`, `NSFaceIDUsageDescription` (metinler `apple-gizlilik-etiketleri.md` §4), `ITSAppUsesNonExemptEncryption = NO` (yalnız işletim sisteminin HTTPS/TLS'i kullanılıyor; şifreleme beyanı sorusunu her yüklemede sormaz), `PrivacyInfo.xcprivacy`.
5. **Android:** `targetSdkVersion 36` (31 Ağustos 2026'dan beri yeni uygulama ve güncellemeler için şart), izinler yalnız `INTERNET`, `CAMERA`, `USE_BIOMETRIC`, `POST_NOTIFICATIONS`.
6. **Arka uç canlıda hazır:** `STAFF_APP_ORIGINS` mağaza ortamlarında; `cp.<platform>` için `/public/app-entry/*` Cloudflare Access atlama kuralı (adr/0094 Ek §5); FCM gönderimi için hizmet hesabı (aşağıda §3.6) üst panelden mağaza ortamına; demo mağaza ve inceleme hesabı (`inceleme-notlari.md` §2); inceleme girişi Seçenek A (önerilen) birleşmiş.
7. **Firebase Analytics kapalı:** Firebase projesinde Google Analytics açılmaz ve uygulamaya yalnız `FirebaseMessaging` eklenir. Açılırsa gizlilik etiketleri ve politika değişir.

## 1. Hesaplar

### 1.1 Apple Developer Program (bireysel)

1. İki adımlı doğrulaması açık bir Apple hesabıyla <https://developer.apple.com/programs/enroll/> → "Individual / Sole Proprietor". Kimlikteki yasal ad girilir; bu ad App Store'da satıcı adı olur. Yıllık ücret ödenir.
2. Onaydan sonra App Store Connect → **Business** (Agreements): güncel "Free Apps" sözleşmesi hesap sahibince kabul edilir (ücretsiz uygulama için banka/vergi bilgisi gerekmez). Bu yapılmadan uygulama kaydı açılmaz.

### 1.2 Google Play Console (kişisel hesap)

1. <https://play.google.com/console/signup> → hesap türü **Kişisel (Personal)**. Tek seferlik kayıt ücreti; kimlik doğrulaması (resmî kimlik), iletişim e-postası ve telefon doğrulaması.
2. Yeni kişisel hesaplarda Play Console mobil uygulamasıyla bir Android cihaza erişim doğrulaması istenebilir.
3. **Kapalı test şartı (doğrulandı, 2026-12-11):** 13 Kasım 2023'ten sonra açılan kişisel hesaplar üretime çıkmadan önce **en az 12 test kullanıcısıyla, art arda en az 14 gün** süren bir kapalı test yapar; test kullanıcıları üretim başvurusu günü de katılmış olmalıdır. 14 günden önce ayrılan sayılmaz; ayrılıp dönen için 14 gün baştan başlar. Kurumsal hesaplar bu şarttan muaftır (D-U-N-S numarası gerekir). Bkz. §6.

## 2. Apple: kimlik ve APNs anahtarı

1. **Bundle ID kaydı:** <https://developer.apple.com/account/resources> → Identifiers → (+) → App IDs → App → Description "Quant Ticaret Panel", **Explicit** `com.quantdijital.panel` → Capabilities: **Push Notifications** işaretle → Register.
2. **APNs kimlik doğrulama anahtarı (.p8):** aynı sayfada Keys → (+) → Key Name "QT Panel APNs" → **Apple Push Notification service (APNs)** işaretle → Configure → ortam: geliştirme ve üretim (ikisi birden; "Sandbox & Production"), tür: **Team Scoped** → Continue → Register → **Download**.
   - `.p8` dosyası **yalnız bir kez** indirilebilir; hemen parola yöneticisine konur.
   - **Key ID:** anahtarın ayrıntı sayfasında. **Team ID:** Membership details sayfasında (10 karakter).
3. Anahtar yalnız Firebase'e yüklenir (§3.4); sunucumuz APNs'e doğrudan bağlanmaz, iOS bildirimleri de FCM üzerinden gider.

## 3. Firebase projesi (push)

1. <https://console.firebase.google.com> → Proje ekle → ad "quant-ticaret-panel" → **Google Analytics'i etkinleştirme: kapalı** → oluştur. Ücretsiz (Spark) plan FCM için yeter.
2. **iOS uygulaması ekle:** Apple bundle ID `com.quantdijital.panel`, takma ad "QT Panel iOS" → `GoogleService-Info.plist` indir. App Store ID uygulama kaydından sonra eklenebilir.
3. **Android uygulaması ekle:** paket adı `com.quantdijital.panel` → `google-services.json` indir (Capacitor'da `android/app/` altına).
   - Bu iki yapılandırma dosyası Firebase'e göre sır değildir; yine de depo kuralımız gereği depoya konmaz, derleme sırasında CI sırrından yazılır.
4. **APNs anahtarını yükle:** Proje ayarları (dişli) → **Cloud Messaging** sekmesi → "Apple app configuration" altında iOS uygulaması → **APNs Authentication Key → Upload**: `.p8` dosyası, Key ID, Team ID.
5. **Xcode tarafı** (Capacitor push rehberi): `GoogleService-Info.plist` hedefe eklenir, `FirebaseMessaging` (SPM ya da CocoaPods) eklenir, `AppDelegate`'te `FirebaseApp.configure()` ve APNs jetonunun `Messaging.messaging().apnsToken`'a verilmesi; Capacitor 9'da `Info.plist`'e `FirebaseAppDelegateProxyEnabled = NO`. Eklenti `@capacitor/push-notifications`.
6. **Sunucu kimliği (FCM HTTP v1):** Proje ayarları → **Service accounts** → "Generate new private key" → JSON indir. Bu bir sırdır: yalnız üst panelden mağaza ortamlarına gizli değişken olarak verilir (değişken adı push PR'ında belirlenir; `.env.example`'a yalnız adı yazılır). Google Cloud konsolunda "Firebase Cloud Messaging API (V1)" etkin olmalı (yeni projelerde varsayılan).

## 4. Xcode: imzalama ve yükleme

1. `ios/App/App.xcworkspace` açılır → hedef **App** → **Signing & Capabilities**:
   - **Automatically manage signing** açık; **Team:** bireysel ücretli takım ("[Ad Soyad]"; "Personal Team" olan ücretsiz takım push ve App Store'a yükleme için yetmez).
   - **Bundle Identifier:** `com.quantdijital.panel`.
   - **+ Capability → Push Notifications.** **+ Capability → Background Modes → Remote notifications** (Firebase'in önerdiği; görünür bildirim için şart değil ama sessiz yenilemeye izin verir).
2. **General:** Display Name "QT Panel" (ana ekranda; uzun ad kesilir; öneri, karar sahibin), Version `1.0.0`, Build `1` (her yüklemede artar), hedef cihaz yalnız iPhone (`ekran-goruntuleri-plani.md` §1), en düşük iOS sürümü Capacitor sürümünün desteklediği.
3. `Assets.xcassets/AppIcon` → `ikonlar/app-store-1024.png` (`ikonlar.md`).
4. Gerçek cihazda dene: push (FCM jetonu sunucuya kaydoluyor mu, "Deneme bildirimi"), barkod, Face ID.
5. **Product → Destination: Any iOS Device (arm64) → Product → Archive** → Organizer → **Distribute App → App Store Connect → Upload** (otomatik imzalama). Yükleme birkaç dakikada "Processing" olur, sonra TestFlight'ta görünür.

## 5. App Store Connect

### 5.1 Uygulama kaydı

<https://appstoreconnect.apple.com> → Apps → (+) → **New App**:

| Alan | Değer |
|---|---|
| Platforms | iOS |
| Name | Quant Ticaret Panel |
| Primary Language | Turkish |
| Bundle ID | com.quantdijital.panel (listeden; §2'de kaydedilmiş olmalı) |
| SKU | `qt-panel-ios` (iç kullanım, görünmez) |
| User Access | Full Access |

### 5.2 TestFlight: iç test

1. Yüklenen derleme işlendikten sonra **TestFlight** sekmesi → derlemenin şifreleme sorusu (`ITSAppUsesNonExemptEncryption = NO` ise sorulmaz).
2. **Internal Testing → (+) grup** "Ekip" → kullanıcı ekle. İç test kullanıcıları App Store Connect ekibinin üyeleridir (Account Holder, Admin, App Manager, Developer ya da Marketing rolü), **en çok 100** kişi; inceleme gerekmez. Önce Users and Access'ten davet edilirler.
3. Test edenler iPhone'a **TestFlight** uygulamasını kurar, davetle derlemeyi indirir. Derlemeler TestFlight'ta 90 gün kalır.
4. **Dış test** (pilot mağaza sahipleri gibi ekip dışı kişiler, en çok 10.000): grup açılır, ilk derleme TestFlight için App Review onayından geçer; davet e-postayla ya da herkese açık bağlantıyla.

### 5.3 Sürüm sayfası ve incelemeye gönderme

1. **App Information:** alt başlık, kategori İş / Verimlilik, içerik hakları ("üçüncü taraf içeriği yok"), **Age Rating** anketi (her yanıt "Hayır/Yok").
2. **Pricing and Availability:** Ücretsiz; ülkeler: **yalnız Türkiye** (aşağıdaki AB notu).
3. **App Privacy:** `apple-gizlilik-etiketleri.md`; gizlilik politikası URL'si.
4. **Sürüm 1.0:** ekran görüntüleri (6,9" ve 6,3"), tanıtım metni, açıklama, anahtar kelimeler, destek ve pazarlama URL'si (`liste-metinleri.md`), derleme seçimi, **App Review Information** (`inceleme-notlari.md` §3), **Version Release: Manually release** (onaydan sonra elle yayımla).
5. **Add for Review → Submit.** Ret gelirse Resolution Center'dan yanıt; gerekçeler `inceleme-notlari.md` §4.

### 5.4 AB tacir bilgisi (Dijital Hizmetler Yasası)

Uygulama AB'de dağıtılırsa Apple tacir (trader) beyanı ister; **bireysel geliştirici tacirse adres (ya da posta kutusu), telefon ve e-posta AB ürün sayfasında herkese açık yayımlanır**. Öneri: ilk sürüm yalnız Türkiye'de; AB gerekirse kurumsal hesaba geçtikten sonra (şirket adresiyle). Uygulama yalnız AB dışında dağıtılıyorsa App Store'da tacir sayılmazsın.

## 6. Google Play Console

### 6.1 Uygulama oluşturma

Play Console → **Uygulama oluştur**: ad "Quant Ticaret Panel", varsayılan dil Türkçe (tr-TR), **Uygulama**, **Ücretsiz**, beyanlar (Geliştirici Programı Politikaları, ABD ihracat yasaları) → oluştur. Ardından **Kontrol paneli → "Uygulamanızı ayarlayın"** görevleri:

| Görev | Yanıt / kaynak |
|---|---|
| Gizlilik politikası | `https://[SİTE]/uygulama/gizlilik` |
| Giriş bilgileri (uygulama erişimi) | `inceleme-notlari.md` §5 |
| Reklamlar | Hayır |
| İçerik derecelendirmesi (IARC anketi) | `liste-metinleri.md` "Diğer alanlar" |
| Hedef kitle | 18 ve üstü |
| Haber uygulaması / Devlet uygulaması / Finansal özellikler / Sağlık | Hayır |
| Veri güvenliği | `google-veri-guvenligi.md` |
| Ana mağaza girişi | `liste-metinleri.md`, `ikonlar/play-store-512.png`, öne çıkan görsel, ekran görüntüleri |
| Mağaza ayarları | Kategori İş, iletişim e-postası, web sitesi |

### 6.2 Derleme (AAB) ve imzalama

1. `npx cap sync android` → Android Studio → **Build → Generate Signed App Bundle** → **yeni yükleme anahtarı** (upload keystore) oluştur; dosya ve şifreleri parola yöneticisine ve ayrı bir yedeğe konur (kaybolursa Play Console'dan sıfırlama istenir ama zaman alır).
2. **Play App Signing** varsayılan olarak açıktır: uygulama imzalama anahtarını Google saklar, biz yalnız yükleme anahtarıyla imzalarız.
3. `versionCode` her yüklemede artar; `versionName` `1.0.0`.

### 6.3 İç test (hızlı deneme)

Test → **Dahili test** → test kullanıcıları (e-posta listesi, **en çok 100**) → yeni sürüm → AAB yükle → sürüm notu → yayınla → katılım bağlantısını paylaş. Dahili test standart incelemeden geçmeyebilir; dakikalar içinde kurulur. **Bu test, 12 kişi / 14 gün şartını karşılamaz** (şart "kapalı test" der); ayrıca dahili teste katılan kullanıcı, oradan ayrılana kadar kapalı test sürümünü alamaz: kapalı teste geçecek kişileri dahili listeden çıkar.

### 6.4 Kapalı test (üretim için zorunlu)

1. Test → **Kapalı test** → parça (Alpha) → ülke: Türkiye → test kullanıcıları: e-posta listesi ya da Google Grubu → sürüm oluştur (AAB) → incelemeye gönder → onaydan sonra katılım bağlantısı.
2. **En az 12 kişi, 14 gün art arda** katılmış kalmalı. Öneri: **15–20 kişi** (yedek pay), herkes Android telefon ve Google hesabıyla bağlantıdan katılır ve uygulamayı Play'den kurar.
3. Test kullanıcılarının girebilmesi için her birine **demo mağazada kendi e-postasıyla personel hesabı** açılır (ya da pilot mağazada gerçek hesabı). Ortak hesap verilmez.
4. Katılımı canlı tut: test süresince birkaç derleme yayımla ve kullanıcılardan geri bildirim iste; üretim başvurusu formu testin nasıl yürüdüğünü ve geri bildirimi sorar.
5. 14. günden sonra **Kontrol paneli → Üretime erişim başvurusu** → anket → Google incelemesi.

### 6.5 Üretim

Erişim verildikten sonra Üretim → yeni sürüm (aynı AAB ya da yenisi) → ülkeler: Türkiye → **aşamalı dağıtım** (%20 → %100) → incelemeye gönder.

## 7. Push'un uçtan uca denetimi (iki platform)

1. Uygulamada giriş → Ayarlar → Güvenlik → Bildirimler → bu cihazı aç (izin istemi yalnız düğmeye basınca çıkar).
2. Sunucuda `staff_push_device` satırı `kind = "fcm"` ile oluşur (adr/0094 §4).
3. "Deneme bildirimi gönder" → kilit ekranında görünür; dokununca ilgili ekran açılır.
4. Demo vitrinden havale ile sipariş → "Yeni sipariş" bildirimi. Bildirim metninde müşteri adı yok (adr/0094 §5).
5. Çıkış yap → cihaz satırı silinir.

## 8. Sürüm sonrası

- Her sürümde: `Build`/`versionCode` artır, "Bu sürümdeki yenilikler" yaz, gizlilik etiketini ve veri güvenliği formunu değişikliğe göre gözden geçir.
- Yıllık: Apple üyeliği yenilenir (yenilenmezse uygulama mağazadan kalkar); Play'de hedef API yükseltmesi her yıl Ağustos sonu.
- APNs anahtarının süresi yoktur ama sızarsa Apple Developer'da iptal edilip yenisi Firebase'e yüklenir.

## 9. Sonra: kurumsal hesaba geçiş

Quant Dijital kurulunca (docs/25): Apple'da bireysel hesap kuruluşa dönüştürülebilir ya da uygulama kurumsal hesaba **App Transfer** ile aktarılır (D-U-N-S gerekir); Google'da uygulama kurumsal geliştirici hesabına aktarılır. Satıcı adı şirket olur; gizlilik politikasındaki "platform işleteni" ve AB tacir bilgisi güncellenir. Bundle ID ve paket adı aynı kalır, kullanıcılar uygulamayı yeniden kurmaz.

## Kaynaklar

- Apple Developer Program kaydı: <https://developer.apple.com/programs/enroll/>
- Apple, özel anahtar oluşturma (APNs, yalnız bir kez indirilir): <https://developer.apple.com/help/account/keys/create-a-private-key>
- App Store Connect, yeni uygulama kaydı (alanlar; Business sözleşmesi önkoşulu): <https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app>
- TestFlight (iç test 100 kişi ve roller, dış test 10.000 ve inceleme): <https://developer.apple.com/testflight/>
- App Store Connect, AB Dijital Hizmetler Yasası tacir şartları: <https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/>
- App Review Guidelines (3.1.1, 3.1.3): <https://developer.apple.com/app-store/review/guidelines/>
- Firebase, iOS'ta FCM ve APNs anahtarı yükleme: <https://firebase.google.com/docs/cloud-messaging/ios/client>
- Capacitor, Firebase ile push bildirimleri: <https://capacitorjs.com/docs/guides/push-notifications-firebase>
- Google Play, yeni kişisel hesaplar için test şartı (12 kişi, 14 gün, 13 Kasım 2023): <https://support.google.com/googleplay/android-developer/answer/14151465>
- Google Play, test parçaları (dahili 100 kişi, kapalı test listeleri ve gruplar): <https://support.google.com/googleplay/android-developer/answer/9845334>
- Google Play, uygulama oluşturma ve ayarlama: <https://support.google.com/googleplay/android-developer/answer/9859152>
- Google Play, Play App Signing: <https://support.google.com/googleplay/android-developer/answer/9842756>
- Google Play, hedef API düzeyi (31 Ağustos 2026'dan beri API 36): <https://developer.android.com/google/play/requirements/target-sdk>
- Google Play, Payments politikası: <https://support.google.com/googleplay/android-developer/answer/9858738>

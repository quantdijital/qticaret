# App Store gizlilik etiketleri (App Privacy) yanıtları

> App Store Connect → Uygulama → **App Privacy** (Uygulama Gizliliği). Yanıtlar `gizlilik-politikasi.md` ile tutarlıdır; politika değişirse burası da değişir.
> Apple'ın tanımı: "toplamak" = veriyi cihazdan, gerçek zamanlı isteği karşılamaktan uzun süre erişilebilecek biçimde göndermek. Kişisel veri, ilgili mevzuatta tanımlandığı ölçüde "kullanıcıya bağlı" sayılır. Uygulamada üçüncü taraf SDK'sı yalnız Firebase Cloud Messaging'dir (push); analiz, reklam ve çökme raporu SDK'sı yoktur. Etiket bu duruma göredir: bir SDK eklenirse etiket yeniden yanıtlanır.

## 1. Gizlilik politikası URL'si

`https://[SİTE]/uygulama/gizlilik`

## 2. "Bu uygulamadan veri topluyor musunuz?"

**Evet.**

## 3. Toplanan veri türleri

Hepsi için ortak yanıtlar:

- **Amaç:** yalnız **Uygulama İşlevselliği** (App Functionality). Üçüncü taraf reklam, geliştiricinin reklam ve pazarlaması, analiz, ürün kişiselleştirme, diğer amaçlar: **işaretlenmez**.
- **Kullanıcının kimliğine bağlı mı (Linked to the user):** **Evet** (personel hesabına bağlı tutulur).
- **İzleme (tracking) için kullanılıyor mu:** **Hayır.**

| Apple kategorisi → veri türü | İşaretle | Neden |
|---|---|---|
| Contact Info → **Email Address** | Evet | Giriş kapısına mağazayı bulmak için girilen e-posta; personel hesabındaki e-posta. |
| Contact Info → **Name** | Evet | Personelin profilindeki adı; uygulamada müşteri kaydı düzenlenince (ör. sipariş adresindeki alıcı adı) girilen ad. |
| Contact Info → **Phone Number** | Evet | Personel uygulamada müşterinin ya da siparişin telefonunu düzeltebilir (sipariş adresi). Temkinli yanıt; aşağıdaki not 1. |
| Contact Info → **Physical Address** | Evet | Sipariş teslimat adresini düzeltme, kargo bilgisi. Not 1. |
| User Content → **Photos or Videos** | Evet | Ürün görseli yükleme (yalnız kullanıcının seçtiği ya da çektiği görsel). Uygulamada görsel yükleme yoksa işaretlenmez. |
| User Content → **Customer Support** | Evet | Panelin destek talebi ekranından platforma yazılan mesajlar ve ekran görüntüleri. |
| User Content → **Other User Content** | Evet | Sipariş notu, ürün metni, mağaza adına yazılan içerik. |
| Identifiers → **User ID** | Evet | Personel kullanıcı kimliği, uygulama oturum kimliği. |
| Identifiers → **Device ID** | Evet | Push bildirimi için Firebase Cloud Messaging jetonu (cihaz düzeyinde kimlik). Not 2. |
| Other Data Types → **Other Data** | Evet | Denetim kaydı: kimin hangi işlemi ne zaman yaptığı, IP adresi ve cihaz bilgisiyle (güvenlik; Apple'ın "App Functionality" tanımı güvenlik tedbirlerini kapsar). Google formundaki "Diğer işlemler" satırının karşılığı. |

**İşaretlenmeyenler (toplanmıyor):** Health & Fitness, Financial Info, Location (kesin ve yaklaşık), Sensitive Info, Contacts, Browsing History, Search History (ürün araması yalnız isteği karşılamak için gönderilir, kişiye bağlı saklanmaz), Purchases (personelin kendi satın alımı yok), Usage Data (analiz yok; denetim kaydı iş işlemlerini tutar, dokunma/ekran kullanımını değil), Diagnostics (çökme/performans SDK'sı yok), Surroundings, Body, Audio Data, Gameplay Content, Emails or Text Messages.

## 4. Notlar ve kararlar

1. **Müşteri verisi (telefon, adres, ad).** Apple, başkalarına ait verinin (personelin işlediği müşteri kaydı) nasıl etiketleneceğini açıkça söylemiyor; yalnız "belirli bir veri türünü girmeyi istiyorsanız bildirin" diyor. Uygulama sipariş adresini ve müşteri bilgisini düzenleme alanı sunduğu için temkinli yol bunları beyan etmektir. Telefon ekranında müşteri/adres düzenleme kapalı tutulursa Phone Number ve Physical Address çıkarılabilir. **Öneri: beyan et** (eksik beyan inceleme reddi ve güven kaybı demektir; fazla beyanın bedeli yoktur).
2. **Push jetonu.** Apple sayfası push jetonundan söz etmiyor; jeton "diğer cihaz düzeyinde kimlik" tanımına uyduğu için Device ID olarak beyan edilir. İzleme için kullanılmaz.
3. **IP adresi.** Denetim kaydında ve hız sınırında tutulur; Apple'ın listesinde ayrı tür yoktur, "Other Data" satırında anlatıldı. Konum çıkarılmadığı için Location işaretlenmez.
4. **Biyometri.** Face ID doğrulamasını işletim sistemi yapar; veri cihazdan çıkmaz, toplanmış sayılmaz. `Info.plist`'te `NSFaceIDUsageDescription` metni: "Uygulamayı Face ID ile kilitlemek ve açmak için kullanılır."
5. **Kamera.** Barkod görüntüsü cihazda işlenir, gönderilmez; toplanmış sayılmaz. `NSCameraUsageDescription`: "Ürün barkodunu okutmak ve ürün görseli çekmek için kamerayı kullanır." (Görsel çekme yoksa ikinci kısım çıkar.)
6. **Fotoğraf kitaplığı.** Seçici (PHPicker) kullanılırsa izin istenmez; yine de yüklenen görsel Photos or Videos olarak beyan edilir.
7. **Gizlilik bildirim dosyası (Privacy Manifest).** Uygulama paketine `PrivacyInfo.xcprivacy` eklenir: `NSPrivacyTracking = false`, boş `NSPrivacyTrackingDomains`, toplanan türler yukarıdaki tabloyla aynı, kullanılan "required reason API"ler (ör. `UserDefaults` → `CA92.1`) gerekçesiyle. Capacitor ve Firebase kendi manifestlerini taşır; Xcode'un "Generate Privacy Report" çıktısı bu tabloyla karşılaştırılır.
8. **Hesap silme (5.1.1(v)).** Uygulamada hesap açılmaz (hesabı mağaza açar), bu yüzden uygulama içi silme zorunlu değildir; yine de Ayarlar'da "Hesabımı sil" bağlantısı destek sayfasının `#hesap-silme` bölümüne götürür (öneri, düşük maliyet).

## 5. Yayın sonrası

Etiket uygulama sürümünden bağımsız güncellenir. Yeni bir SDK (ör. çökme raporu) eklendiğinde Diagnostics → Crash Data / Performance Data, amaç App Functionality, "bağlı" ya da "bağlı değil" yanıtı o SDK'nın yapılandırmasına göre güncellenir; gizlilik politikası §2.5 de değişir.

## Kaynaklar

- Apple, App Privacy Details (toplama, isteğe bağlı beyan, bağlantı ve izleme tanımları, veri türleri): <https://developer.apple.com/app-store/app-privacy-details/>
- Apple, Privacy manifest files: <https://developer.apple.com/documentation/bundleresources/privacy-manifest-files>
- App Review Guidelines 5.1.1(v) hesap silme: <https://developer.apple.com/app-store/review/guidelines/#5.1.1>
- Apple, uygulama içi hesap silme: <https://developer.apple.com/support/offering-account-deletion-in-your-app/>

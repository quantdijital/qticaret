# Google Play veri güvenliği (Data safety) formu yanıtları

> Play Console → Uygulama → **Politika ve programlar → Uygulama içeriği → Veri güvenliği**. Yanıtlar `gizlilik-politikasi.md` ve `apple-gizlilik-etiketleri.md` ile tutarlıdır.
> Google'ın tanımı: "toplama" = verinin uygulamadan (ve içindeki SDK'lardan) cihaz dışına gönderilmesi. "Paylaşma" = üçüncü tarafa aktarım; yalnız bizim adımıza ve talimatımızla işleyen hizmet sağlayıcılar (barındırma, Firebase Cloud Messaging, e-posta servisi) paylaşma sayılmaz. Mağaza, personelin kendi işvereni ve verinin sorumlusu olduğu için paylaşma değildir (hesap zaten onun sunucusundadır).

## 1. Veri toplama ve güvenlik

| Soru | Yanıt |
|---|---|
| Uygulamanız gerekli kullanıcı veri türlerinden herhangi birini topluyor veya paylaşıyor mu? | **Evet** |
| Uygulamanızın topladığı tüm kullanıcı verileri aktarım sırasında şifreleniyor mu? | **Evet** (bütün trafik HTTPS/TLS; FCM de TLS) |
| Hangi hesap oluşturma yöntemlerini destekliyorsunuz? | **"Uygulamam kullanıcıların hesap oluşturmasına izin vermiyor"** seçeneği. Gerekçe: personel hesabını mağaza sahibi web panelinden davetle açar; uygulamada kayıt ya da kayda yönlendiren bağlantı yoktur. Google'ın hesap silme şartı "uygulama içinden ya da uygulamanın yönlendirdiği bir akışla hesap oluşturma" durumunda doğar. |
| Kullanıcıların verilerinin silinmesini isteyebilecekleri bir yol sağlıyor musunuz? | **Evet**: `https://[SİTE]/uygulama/destek#hesap-silme` (isteğe bağlı alan; yine de doldurulur) |

> **Dikkat:** Uygulamaya ileride "mağaza aç", "kaydol" ya da davet kabul akışı eklenirse hesap oluşturma sorusu "Evet" olur; o zaman uygulama içinde hesap silme yolu ve web silme bağlantısı **zorunlu** hâle gelir.

## 2. Veri türleri

Her satır için ortak yanıtlar: **Toplanıyor: evet · Paylaşılıyor: hayır · Geçici olarak mı işleniyor: hayır** (giriş kodu ve hız sınırı sayacı dışındakiler saklanıyor).

| Google kategorisi → tür | Zorunlu mu, isteğe bağlı mı | Amaçlar | Neden |
|---|---|---|---|
| Kişisel bilgiler → **E-posta adresi** | Zorunlu (giriş için) | Uygulama işlevselliği; Hesap yönetimi; Sahtekârlığı önleme, güvenlik ve uyumluluk | Mağazayı bulma ve giriş kodu; personel hesabı. |
| Kişisel bilgiler → **Ad** | İsteğe bağlı | Uygulama işlevselliği; Hesap yönetimi | Personel profili; müşteri/sipariş kaydında düzeltilen ad. |
| Kişisel bilgiler → **Kullanıcı kimlikleri** | Zorunlu | Uygulama işlevselliği; Hesap yönetimi; Sahtekârlığı önleme, güvenlik ve uyumluluk | Personel kullanıcı kimliği, oturum kimliği. |
| Kişisel bilgiler → **Telefon numarası** | İsteğe bağlı | Uygulama işlevselliği | Sipariş adresindeki telefonu düzeltme (temkinli beyan; bkz. Apple notu 1). |
| Kişisel bilgiler → **Adres** | İsteğe bağlı | Uygulama işlevselliği | Teslimat adresini düzeltme, kargo bilgisi. |
| Fotoğraflar ve videolar → **Fotoğraflar** | İsteğe bağlı | Uygulama işlevselliği | Ürün görseli yükleme. Uygulamada görsel yükleme yoksa beyan edilmez. |
| Mesajlar → **Diğer uygulama içi mesajlar** | İsteğe bağlı | Uygulama işlevselliği; Hesap yönetimi | Platform desteğine yazılan talep ve mesajlar. |
| Uygulama etkinliği → **Kullanıcı tarafından oluşturulan diğer içerikler** | İsteğe bağlı | Uygulama işlevselliği | Sipariş notu, ürün metni, mağaza adına yazılan içerik. |
| Uygulama etkinliği → **Diğer işlemler** | Zorunlu | Sahtekârlığı önleme, güvenlik ve uyumluluk | Denetim kaydı: kimin hangi işlemi ne zaman yaptığı (IP ve cihaz bilgisiyle). |
| Cihaz veya diğer kimlikler → **Cihaz veya diğer kimlikler** | İsteğe bağlı (bildirimleri açana) | Uygulama işlevselliği | Firebase Cloud Messaging jetonu. |

**Beyan edilmeyenler:** Konum (kesin, yaklaşık), Finansal bilgiler (personelin ödeme bilgisi yok; sipariş tutarı mağazanın iş verisidir), Sağlık ve fitness, Kişiler, Takvim, Dosyalar ve dokümanlar, Ses dosyaları, Web'de gezinme, Yüklü uygulamalar, Uygulama bilgileri ve performans (çökme günlüğü, teşhis: SDK yok), Uygulama içi arama geçmişi (arama yalnız isteği karşılamak için gönderilir; kişiye bağlı saklanmaz), Irk/din/siyasi görüş gibi hassas bilgiler.

## 3. Notlar

1. **Hizmet sağlayıcılar paylaşma sayılmaz:** Firebase Cloud Messaging (push), barındırma, e-posta gönderim servisi bizim adımıza ve talimatımızla işler. Bu yüzden "paylaşılıyor" sütunu her satırda "hayır".
2. **Giriş kodu ve hız sınırı sayacı** kısa süreli tutulur (10 dakika / 1 saat) ama gerçek zamanlı isteği aşan süre saklandıkları için "geçici işleme" istisnasına girmez; e-posta satırının içinde beyan edilmiş sayılır.
3. **IP adresi** Google'da ayrı bir tür değildir; denetim kaydı "Diğer işlemler" satırında, güvenlik amacıyla beyan edildi. Konum çıkarılmıyor.
4. **Biyometri ve kamera:** cihazda işlenir, cihazdan çıkmaz; toplama değildir. Android izinleri: `CAMERA` (barkod), `USE_BIOMETRIC`, `POST_NOTIFICATIONS` (Android 13+), `INTERNET`. Konum, rehber, depolama izni istenmez.
5. **Bağımsız güvenlik incelemesi** (MASA) yapılmadı: "Bağımsız güvenlik incelemesi" rozeti işaretlenmez.
6. **Formun önizlemesi** yayımlanmadan önce Play Console'daki "Önizleme"de görülür; Apple etiketiyle aynı türleri gösterdiği kontrol edilir.

## 4. Giriş bilgileri (Sign-in details) bölümü

Veri güvenliğiyle aynı "Uygulama içeriği" sayfasındadır: **"Tüm işlevler veya bazı işlevler kısıtlı"** seçilir, inceleme hesabı talimatı `inceleme-notlari.md` §Google'dan yapıştırılır.

## Kaynaklar

- Google Play, Data safety formu ve tanımlar (toplama, paylaşma, istisnalar, veri türleri, güvenlik soruları): <https://support.google.com/googleplay/android-developer/answer/10787469>
- Google Play, hesap silme şartı: <https://support.google.com/googleplay/android-developer/answer/13327111>
- Google Play, Kullanıcı Verileri politikası: <https://support.google.com/googleplay/android-developer/answer/10144311>

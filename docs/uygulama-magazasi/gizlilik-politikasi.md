# Gizlilik politikası: Quant Ticaret Panel

> **Yayımlamadan önce (sahip için; bu kutu yayımlanmaz).**
> Bu metin web sitesinde `https://[SİTE]/uygulama/gizlilik` adresinde yayımlanır; App Store Connect ve Play Console'a bu adres girilir. Taslaktır: KVKK danışmanı görmeden "taslak" işareti kalkmaz (docs/12, "Platformun kendi KVKK aydınlatma metni"). Köşeli parantezli yerler doldurulur.
>
> **Veri sorumlusu kim? (gerekçe ve varsayımlar; onayın gerekiyor)**
>
> 1. **Mağaza içindeki personel verisi: veri sorumlusu mağazadır.** Personel hesabını mağaza açar, rolünü mağaza verir, kişiyi ekipten mağaza çıkarır; uygulama oturumu (`staff_app_session`), push cihazı (`staff_push_device`) ve denetim kaydı o mağazanın kendi sunucusunda ve veritabanında durur (instance-per-tenant). Amaç ve araç mağazanın işidir; platform onun adına barındırır ve işletir. Bu, docs/12'deki "platform = veri işleyen, tenant = veri sorumlusu" kuralı ve `docs/runbooks/veri-ihlali.md` ile aynıdır. Platformla mağaza arasındaki veri işleme sözleşmesi bu uygulamayı da kapsamalıdır.
> 2. **Giriş kapısı (e-postayla mağaza bulma): veri sorumlusu platformdur (öneri).** Kapı birden çok mağazanın personel listesini (e-postaların anahtarlı özeti, `cp_staff_directory`) bir arada tutar ve bir e-postanın hangi mağazalarda olduğunu söyler; tek bir mağazanın adına yapılan bir işleme olarak anlatılamaz, amacını ve aracını platform belirler (adr/0094 Ek §5). Kodu gönderme, hız sınırı ve kötüye kullanım önleme de buradadır. Hukuki sebep olarak meşru menfaat (KVKK md. 5/2-f) önerilir. Alternatif: kapıyı da veri işleyen faaliyeti sayıp veri işleme sözleşmesine yazmak. KVKK danışmanına sorulacak.
> 3. **Destek yazışması ve uygulama mağazası iletişimi: veri sorumlusu platformdur.** Kişi bize doğrudan yazdığında.
> 4. **Platformun kimliği:** Quant Dijital henüz kurulmadı (docs/25). Uygulama sahibin **bireysel** Apple ve Google hesabından yayımlanacağı için şirket kurulana kadar platformu işleten ve bu politikadaki "biz" sahibin kendisidir (gerçek kişi; `[PLATFORM İŞLETENİ]`). Şirket kurulunca politika güncellenir ve uygulama kurumsal hesaba aktarılır (`gonderim-adimlari.md` §9). VERBİS kaydı yükümlülüğü bu değişiklikte yeniden değerlendirilir.
> 5. **Yurt dışına aktarım:** push bildirimleri Google Firebase Cloud Messaging (FCM) ve Apple Push Notification service (APNs) üzerinden gider; giriş kodu e-postası e-posta servisinden (`[E-POSTA SERVİSİ]`, adr/0091'deki gönderim altyapısı) çıkar. Bunlar yurt dışındadır. KVKK md. 9 (2024 değişikliği) için standart sözleşme ve Kurul'a bildirim gerekip gerekmediği danışmana sorulur; sunucuların konumu `[SUNUCU KONUMU]` olarak yazılır (adr/0003).
> 6. **Doğrulanacak teknik iddialar** (uygulama derlenince kontrol edilir; tutmuyorsa metin düzeltilir): uygulamada analiz, reklam, çökme raporu SDK'sı yok; müşteri verisi cihazda kalıcı saklanmıyor (yalnız bellekte); kamera görüntüsü cihazdan çıkmıyor; yüz/parmak izi verisine uygulama erişmiyor; Keychain/Keystore'da yalnız aşağıda sayılanlar duruyor.

---

**Son güncelleme:** [GÜN AY 2026] · **Sürüm:** 1.0 (taslak)

Bu politika, **Quant Ticaret Panel** mobil uygulamasını ("Uygulama") kullanan mağaza sahipleri ve mağaza çalışanları ("personel") için hazırlanmıştır. Uygulama, Quant Ticaret e-ticaret altyapısında çalışan mağazaların yönetim panelini telefonda açar. Uygulama alışveriş yapmak için değildir; tüketicilere açık bir hesap, satın alma ya da ödeme içermez.

Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu'nun ("KVKK") 10. maddesi kapsamında aydınlatma amacı da taşır.

## 1. Kim sorumlu?

Uygulamada iki ayrı taraf kişisel veri işler:

| Ne | Veri sorumlusu | Açıklama |
|---|---|---|
| Mağazadaki personel hesabın, rolün, uygulama oturumların, bildirim cihazların, işlem kayıtların | **Çalıştığın mağaza** (mağazayı işleten şirket ya da kişi) | Her mağazanın sunucusu ve veritabanı ayrıdır. Biz bu verileri mağaza adına, onun talimatıyla barındırır ve işletiriz (veri işleyen). |
| Giriş kapısı: e-postanla hangi mağazalarda çalıştığını bulmak, tek kullanımlık kodu göndermek | **[PLATFORM İŞLETENİ]** ("biz") | Birden çok mağazayı kapsadığı için bu işlemi biz yürütürüz. |
| Bize doğrudan yazdığın destek talepleri | **[PLATFORM İŞLETENİ]** | |

**[PLATFORM İŞLETENİ]:** [Ad Soyad / Unvan], [Adres], [MERSİS / vergi no, varsa]. İletişim: [KVKK E-POSTA].

Mağazanın kimlik ve iletişim bilgisi, mağazanın kendi web sitesindeki KVKK aydınlatma metninde yer alır; mağaza ile ilgili taleplerini doğrudan ona iletebilirsin.

## 2. Hangi verileri işliyoruz?

### 2.1 Giriş kapısı (biz)

- **E-posta adresin:** mağazanı bulmak için girdiğin adres. Adresi saklamayız: personel listesinde yalnız anahtarlı özeti (geri çevrilemeyen bir parmak izi) tutulur ve mağazalar bu listeyi düzenli olarak günceller. Adresin bir mağazada kayıtlıysa ona 6 haneli bir kod göndeririz. Yanıtımız adresin kayıtlı olup olmadığını belli etmez.
- **Tek kullanımlık kod:** yalnız özeti tutulur; 10 dakika geçerlidir, 5 yanlış denemede düşer.
- **IP adresin ve istek sayıları:** kötüye kullanımı önlemek için kısa süreli sayaçlarda (en çok bir saat).
- Kod doğru girilince sana çalıştığın mağazaların adı ve panel adresi gösterilir; seçtiğin mağazalar cihazında hatırlanır.

### 2.2 Mağazandaki hesabın (mağaza; biz onun adına)

- **Hesap bilgileri:** adın, e-posta adresin, rolün; şifren yalnız geri çevrilemeyen özet olarak, iki adımlı doğrulama sırrın şifreli olarak saklanır.
- **Uygulama oturumu:** oturum kimliği, cihaz etiketi (ör. "iPhone 15"; en çok 60 karakter), açılış, son kullanım ve bitiş zamanı. Oturum anahtarı (yenileme belirteci) sunucuda yalnız anahtarlı özet olarak durur. Oturum 30 gün kullanılmazsa kendiliğinden biter.
- **Bildirim cihazı (bildirimleri açarsan):** cihazının bildirim jetonu (Firebase Cloud Messaging), cihaz etiketi, hangi bildirim gruplarını açtığın, son kayıt zamanı, art arda başarısız gönderim sayısı.
- **İşlem kaydı (denetim kaydı):** panelde yaptığın işlemler (ör. siparişi kargoya verme, fiyat değiştirme), zamanı, IP adresin ve cihaz/tarayıcı bilgisi. Güvenlik ve hesap verebilirlik için tutulur.
- **Uygulamada girdiğin içerik:** sipariş notu, ürün bilgisi, stok ve fiyat, eklediğin ürün görselleri, mağaza adına yazdığın mesajlar. Bunlar mağazanın iş verisidir.

### 2.3 Uygulamada gördüğün müşteri verileri

Rolünün izin verdiği ölçüde mağazanın müşteri ve sipariş verilerini (ad, teslimat adresi, telefon, sipariş içeriği) görürsün. Bu verilerin veri sorumlusu mağazadır ve mağazanın kendi aydınlatma metnine tabidir. Uygulama bu verileri yalnız ekranda göstermek için yükler; cihazda kalıcı olarak saklamaz.

### 2.4 Yalnız cihazında kalanlar

- **Oturum anahtarların** ve **seçtiğin mağaza listesi:** iPhone'da Anahtar Zinciri (Keychain), Android'de Keystore ile korunan güvenli depoda.
- **Face ID / parmak izi:** uygulama kilidini açarsan biyometrik doğrulamayı işletim sistemi yapar. Uygulama yüzüne ya da parmak izine ait hiçbir veriyi görmez, almaz, saklamaz; yalnız "doğrulandı / doğrulanmadı" yanıtını alır. Hassas işlemlerde yeniden doğrulama için şifreni cihazda saklamayı seçersen, şifren güvenli depoda biyometrik doğrulamayla açılacak biçimde durur ve yalnız mağazanın sunucusuna gönderilir.
- **Kamera:** barkod okuturken görüntü cihazında işlenir; fotoğraf çekilmez, kaydedilmez, gönderilmez. Sunucuya yalnız okunan barkod numarası arama için gider. Ürün görseli eklerken yalnız senin seçtiğin ya da çektiğin görsel yüklenir.

### 2.5 İşlemediklerimiz

Uygulamada reklam yoktur. Seni uygulamalar ve siteler arasında izlemeyiz (tracking), reklam kimliğini okumayız, konumunu, rehberini, sağlık verini işlemeyiz. Uygulamaya analiz ya da çökme raporu aracı eklenmemiştir. Apple ve Google'ın, işletim sistemi ayarlarında senin onayınla topladığı çökme ve kullanım istatistikleri o şirketlerin kendi gizlilik politikalarına tabidir.

## 3. Hangi amaçla ve hangi hukuki sebeple?

| Amaç | Veri | Hukuki sebep (KVKK md. 5/2) |
|---|---|---|
| Mağazanı bulmak ve sana giriş kodu göndermek | e-posta, kod, IP | (f) meşru menfaat: personelin doğru mağazaya güvenle girmesi |
| Hesabına giriş, oturumu sürdürme ve sonlandırma | hesap bilgileri, oturum | (c) sözleşmenin ifası (mağaza ile aranızdaki çalışma ya da hizmet ilişkisi ve mağaza ile platform arasındaki hizmet sözleşmesi) |
| Anlık bildirim göndermek | bildirim jetonu, bildirim tercihleri | (c) sözleşmenin ifası; bildirimleri sen açar, istediğin an kapatırsın |
| Güvenlik, kötüye kullanımı önleme, işlem kaydı | IP, cihaz bilgisi, işlem kaydı | (f) meşru menfaat; (ç) hukuki yükümlülük (KVKK md. 12'deki veri güvenliği tedbirleri) |
| Destek talebini yanıtlamak | yazdıkların, iletişim bilgin | (c) sözleşmenin ifası; (f) meşru menfaat |

Özel nitelikli kişisel veri (biyometrik veri dahil) işlemeyiz; biyometrik doğrulama cihazın işletim sisteminde kalır.

## 4. Kimlere aktarılır?

- **Çalıştığın mağaza:** mağazadaki hesabın ve işlemlerin zaten onun sunucusundadır.
- **Barındırma ve altyapı hizmet sağlayıcıları:** sunucular [SUNUCU KONUMU]'ndadır.
- **Bildirim servisleri:** Google Firebase Cloud Messaging (Android ve iPhone) ve Apple Push Notification service (iPhone). Bu servislere bildirim jetonun ve bildirimin metni gider. Bildirim metninde **müşteri kişisel verisi yoktur**: yalnız bildirim türü, sipariş numarası ve tutar (ör. "Yeni sipariş #1234 · 1.250 ₺"). Bildirim metni kilit ekranında görünebilir.
- **E-posta gönderim servisi:** giriş kodunu ulaştırmak için e-posta adresin ve kod.
- **Yetkili kamu kurumları:** kanunen zorunlu olduğunda.

Bildirim ve e-posta servisleri yurt dışındadır; bu aktarım KVKK md. 9'daki usule göre yapılır. Verilerini satmayız, reklam ya da pazarlama amacıyla kimseyle paylaşmayız.

## 5. Ne kadar süre saklanır?

| Veri | Süre |
|---|---|
| Giriş kodu (özet) | 10 dakika |
| Personel listesindeki e-posta özeti | Ekipten çıktığında ya da mağaza kapandığında, mağazanın bir sonraki güncellemesinde (en geç yaklaşık bir saat) silinir |
| Hız sınırı sayaçları (IP, e-posta özeti) | En çok 1 saat |
| Personel hesabı (ad, e-posta, rol) | Mağazada çalıştığın sürece; ekipten çıkarılınca giriş kaldırılır |
| Uygulama oturumu | Oturum bitince (çıkış, şifre değişimi, "diğer oturumları kapat", ekipten çıkarılma ya da 30 gün kullanılmama) 30 gün sonra silinir |
| Bildirim cihazı | Çıkış yaptığında, cihazı ayarlardan kaldırdığında, ekipten çıkarıldığında ya da şifren/2FA'n değiştiğinde hemen; cihaz 90 gün yeniden kaydolmazsa ya da bildirim servisi jetonun geçersiz olduğunu söylerse silinir |
| İşlem kaydındaki IP ve cihaz bilgisi | 2 yıl sonra boşaltılır; işlemin kendisi (kim, ne zaman, ne yaptı) mağazanın kaydında kalır |
| Destek yazışmaları | [SÜRE; kvkk-envanter §5 ile aynı] |

Süreler `docs/kvkk-envanter.md`'deki önerilerdir ve danışman onayıyla kesinleşir. Süresi dolan veriler gecelik saklama işiyle silinir.

## 6. Güvenlik

Uygulama ile sunucular arasındaki bütün trafik şifrelidir (HTTPS/TLS). Erişim belirteçleri 15 dakika geçerlidir ve oturum her istekte denetlenir; çalınan bir oturum anahtarı ikinci kez kullanılırsa oturumun tamamı kapanır. Şifre ve iki adımlı doğrulama zorunlu tutulabilir; hassas işlemler yeniden doğrulama ister. Telefonunu kaybedersen mağaza panelinde Ayarlar → Güvenlik'teki "Diğerlerini kapat" düğmesiyle ya da şifreni değiştirerek o cihazdaki oturumu bitirebilirsin; mağaza sahibi de seni ekipten çıkararak bütün oturumlarını kapatabilir.

## 7. Hakların

KVKK md. 11 uyarınca kişisel verinin işlenip işlenmediğini öğrenme, bilgi isteme, amacına uygun kullanılıp kullanılmadığını öğrenme, aktarıldığı üçüncü kişileri bilme, eksik ya da yanlışsa düzeltilmesini, silinmesini ya da yok edilmesini isteme, itiraz etme ve zararın giderilmesini talep etme hakların vardır.

- **Mağazadaki hesabın ve işlemlerin için:** çalıştığın mağazaya başvur. Hesabının kapatılmasını mağaza sahibi ekipten çıkararak hemen yapabilir.
- **Giriş kapısı ve destek yazışmaları için:** [KVKK E-POSTA] adresine ya da [ADRES]'e yazılı olarak başvur. Mağazaya ait bir talebi bize iletirsen, mağazaya iletir ve sana bilgi veririz.

Başvuruları en geç 30 gün içinde ücretsiz yanıtlarız (Veri Sorumlusuna Başvuru Usul ve Esasları Hakkında Tebliğ). Yanıtı yeterli bulmazsan Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsin.

**Hesap ve veri silme:** uygulamada hesap açılmaz; hesabı mağaza açar. Hesabının ve uygulama verilerinin silinmesini çalıştığın mağazadan ya da `https://[SİTE]/uygulama/destek#hesap-silme` sayfasından isteyebilirsin. Çıkış yaptığında bu cihazın oturumu ve bildirim kaydı hemen silinir.

## 8. Çocuklar

Uygulama işletmeler ve çalışanları içindir; 18 yaşından küçüklere yönelik değildir.

## 9. Değişiklikler

Bu politikayı değiştirirsek güncel metni bu sayfada yayımlar, "Son güncelleme" tarihini yeniler, önemli değişiklikleri uygulamada ya da e-postayla duyururuz.

## 10. İletişim

[PLATFORM İŞLETENİ] · [ADRES] · [KVKK E-POSTA] · Güvenlik açığı bildirimi: guvenlik@quantdijital.com

---

# Privacy Policy: Quant Ticaret Panel (English)

**Last updated:** [DATE] · **Version:** 1.0 (draft). The Turkish version prevails.

Quant Ticaret Panel ("App") is the admin app for shops that run on the Quant Ticaret e-commerce platform. It is used by shop owners and their staff. It is not a shopping app and has no consumer accounts, purchases or payments.

**Who is responsible.** Your staff account, role, app sessions, notification devices and activity log live on your shop's own server; **the shop you work for is the data controller** and we process this data on its behalf. The sign-in gateway that finds your shops by email, and any support request you send us directly, are run by **[PLATFORM OPERATOR]** ("we"), [address], [privacy email].

**What we process.**
- *Sign-in gateway (us):* the email you enter (we keep only a keyed hash of staff emails, never the address), a one-time code (hashed, 10 minutes, 5 attempts), your IP address in short-lived rate-limit counters (up to one hour).
- *Your shop account (the shop):* name, email, role; password as a one-way hash; two-factor secret encrypted; app session (device label such as "iPhone 15", created, last used and expiry times; the refresh token is stored only as a keyed hash); notification device (Firebase Cloud Messaging token, device label, chosen alert groups) if you turn notifications on; activity log of actions in the panel with IP address and device information; content you enter (order notes, product data, product images, messages).
- *Customer data you view:* shown according to your role; controlled by the shop; loaded for display only and not stored on the device.
- *On your device only:* session keys and your saved shop list in the iOS Keychain / Android Keystore. Face ID and fingerprint checks are done by the operating system; the App never receives biometric data. Barcode scanning happens on the device; only the decoded number is sent for search.
- *Not processed:* no ads, no tracking, no advertising identifier, no location, contacts or health data, no analytics or crash-reporting SDK.

**Why.** Finding your shop and sending your code (legitimate interest); signing you in and keeping your session (performance of the contract between you, the shop and the platform); notifications you turn on; security and abuse prevention (legitimate interest, legal obligation); answering support requests.

**Who receives it.** The shop you work for; our hosting providers ([SERVER LOCATION]); Google Firebase Cloud Messaging and Apple Push Notification service for notifications (the notification text contains no customer personal data, only the alert type, order number and amount, and may appear on your lock screen); our email delivery service for the code; authorities where required by law. Some of these providers are outside Türkiye. We never sell your data or share it for advertising.

**Retention.** Code: 10 minutes. Email hash in the staff directory: removed at the shop's next sync after you leave (about an hour). Rate-limit counters: up to one hour. Staff account: while you work for the shop. App session: deleted 30 days after it ends (sign-out, password change, "sign out other sessions", removal from the team, or 30 days unused). Notification device: deleted at sign-out, removal, password/2FA change, after 90 days without re-registration, or when the push service reports the token invalid. IP and device data in the activity log: cleared after 2 years.

**Your rights.** Under Article 11 of Turkish Law No. 6698 (KVKK) you may ask whether your data is processed, request information, correction, deletion, object, and claim damages. For your shop account, contact your shop; the owner can remove you from the team at any time. For the gateway and support, write to [privacy email]; we reply within 30 days free of charge. Accounts are not created in the App; to request deletion of your account and app data, contact your shop or use `https://[SITE]/uygulama/destek#hesap-silme`. Signing out deletes this device's session and notification record immediately.

**Children.** The App is for businesses and their staff, not for anyone under 18.

**Changes and contact.** We will post changes here and update the date. [PLATFORM OPERATOR] · [address] · [privacy email] · security reports: guvenlik@quantdijital.com

---

## Kaynaklar

- 6698 sayılı KVKK (md. 3, 5, 6, 9, 10, 11, 12): <https://www.mevzuat.gov.tr/mevzuatmetin/1.5.6698.pdf>
- Veri Sorumlusuna Başvuru Usul ve Esasları Hakkında Tebliğ: <https://www.kvkk.gov.tr/Icerik/5443/Veri-Sorumlusuna-Basvuru-Usul-ve-Esaslari-Hakkinda-Teblig>
- Apple, App Privacy Details (toplama, bağlantı, izleme tanımları): <https://developer.apple.com/app-store/app-privacy-details/>
- Google Play, Data safety tanımları: <https://support.google.com/googleplay/android-developer/answer/10787469>
- Google Play, hesap silme şartı: <https://support.google.com/googleplay/android-developer/answer/13327111>
- İç kaynaklar: adr/0094 (Ek 2026-12-11 §2, §5, §6), `docs/kvkk-envanter.md` §4 ve §5, `docs/12-kod-disi-gereksinimler.md`, `docs/runbooks/veri-ihlali.md`.

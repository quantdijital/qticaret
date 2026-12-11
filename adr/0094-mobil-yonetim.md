# ADR-0094: Mobil yönetim: panel PWA, personel push bildirimi, uygulama kabuğu

- **Durum:** Önerildi (2026-12-11; sahip isteği aynı gün)
- **Tarih:** 2026-12-11
- **İlgili:** adr/0022 (kendi panelimiz, §4 aynı köken), adr/0091 (canlı mimari ve panel girişi: mağaza başına köken, çerezli oturum), adr/0040 (personel rolleri, 2FA, step-up), adr/0004 (Store API kimlik doğrulama; mobil token açık maddeleri), adr/0036 (bildirim altyapısı), adr/0020 (düşük stok uyarısı)
- **Dayanak:** sahip (2026-12-11): mağaza sahipleri için mobil yönetim; müşteri uygulaması şimdilik değil. Telefonda istenenler: sipariş bildirimi, sipariş işleme, ürün/stok/fiyat, özet ve müşteri. App Store ve Google Play'de de görünsün. Hazır Medusa mobil uygulamaları incelendi (Medusify, Medusa-Admin-Flutter, bloomsynth); sahip hiçbirini beğenmedi.

## Bağlam

- Panel telefona uyuyor: her sayfa 390 px'te denetlendi (docs/06), `phone`/`layout-overflow`/`dialogs`/`scroll` e2e testleri kilitliyor; menü çekmece, pencereler alttan açılan sayfa.
- Panel telefona kurulmuyor: manifest, service worker, ana ekran ikonu yok.
- Yeni sipariş gelince telefona haber yok: zil 60 sn'de bir yoklar (`features/notifications/api.ts`), personel e-postası mağaza geneli anahtarla gider. Sipariş iptali ve iade talebi için personel uyarısı hiç yok.
- Medusa için olgun bir mobil yönetim uygulaması yok (araştırma 2026-12-11): Medusa-Admin-Flutter 15 aydır güncellenmiyor ve beta; Medusify üç haftalık ve tek kişilik. İkisi de yalnız Medusa'nın kendi uçlarını bilir; bizim özel modüllerimiz (kargo, fatura, PayTR, pazaryeri, yapay zekâ) onlarda yok.
- Rakipler satıcıya tek, ortak bir yönetim uygulaması veriyor (Shopify, ikas, Ticimax, IdeaSoft; IdeaSoft en ucuz paketinde bile).
- `docs/entegrasyonlar/entegrator-ozellikleri.md` "ayrı mobil uygulama yapma, duyarlı panel + push yeter" demişti. Bu ADR'nin 1. aşaması o notla aynı yönde; 2. aşaması sahip isteğiyle onu genişletir.

## Karar

1. **Temel kendi panelimizdir.** Hazır mobil uygulama benimsenmez, çatallanmaz. Mobil deneyim `apps/panel`'in üstüne kurulur; her özel modül ve Türkçe arayüz ilk günden içindedir.

2. **1. aşama: panel PWA ve personel push bildirimi.**
   - Panel telefona kurulabilir olur: mağazaya özel manifest (mağaza adı, `brand_color`, ikonlar) herkese açık `public-config` deseninden bir uçla verilir; tek statik derleme tüm mağazalara hizmet ettiği için manifest statik dosya olamaz. İkon için marka görsellerinden 192 ve 512 px türev üretilir; yoksa platform ikonu.
   - Service worker yalnız `push` ve `notificationclick` işler. **Fetch önbelleği yoktur**: eski panelin kurulu cihazda kalması riskine girilmez; çevrimdışı çalışma hedef değildir.
   - Bildirim izni yalnız kullanıcı düğmeye bastığında istenir (iOS şartı). iPhone'da push yalnız Ana Ekrana eklenmiş panelde çalışır (iOS 16.4+); panel bunu söyler.

3. **Push, zil uyarısının ikinci kanalıdır.** Zile (feed) yazılan her uyarı, o uyarıyı görme hakkı olan ve cihazında o grubu açık tutan personelin cihazlarına da gider. Ayrı bir uyarı kataloğu kurulmaz.
   - **Tek bağlantı noktası:** `lib/notifications` altında `createFeedAlerts()`; zil kaydını oluşturur ve yalnız yeni oluşan kayıtlar için push işini başlatır. Bütün zil yazıcıları ona geçer; bir koruma testi `channel: "feed"`'in başka yerde yazılmasını engeller.
   - **Gerekçe (doğrulandı, Medusa 2.22.7):** `createNotifications` özel yöntemdir, olay toplayıcıyı kullanmaz; `notification.notification.created` pratikte yayınlanmaz. `feed` sağlayıcısının `send()`'ine çalışma anında kaydın tamamı geçer ama tip yalnız `to/channel/template/data`'dır; belgesiz davranışa yaslanılmaz.
   - **Tekrar yok:** aynı `idempotency_key` ikinci kayıt oluşturmaz ve dönen listede yer almaz; push da bir kez gider.
   - **Alıcı:** `receiver_id` varsa o kişi; yoksa rolü o `trigger_type`'ı gören (`visibleTriggers(role)`, `lib/notifications/access.ts`) ve cihazında o grubu (`ALERT_GROUPS`) açık tutan personel.

4. **Cihaz kaydı kişiseldir ve kısa yaşar.** Yeni modül `staff-push`, tablo `staff_push_device`: `user_id`, `kind` (`web`; 2. aşamada `fcm`), `endpoint` (benzersiz), abonelik anahtarları (şifreli), cihaz etiketi, cihaz başına açık gruplar (varsayılan: rolün gördüğü tüm gruplar), `last_seen_at`, `failure_count`.
   - Uçlar `/admin/staff/me/push-devices` altında, `OWN` listesinde (kişi yalnız kendi cihazlarını görür ve değiştirir); deneme bildirimi ucu dahil.
   - Push servisi 404/410 dönerse kayıt silinir; geçici hatalar sayılır, eşik aşılınca silinir. Tarayıcısı 90 gün yeniden kaydetmeyen cihaz gecelik saklama işinde silinir (§6 B2). Personel ekipten çıkarılınca (`staff-remove-member`) cihazları silinir. Çıkış yapan cihaz kendi kaydını siler.
   - KVKK envanteri §4'e satır eklenir.

5. **Push yükünde müşteri kişisel verisi yoktur.** Başlık, kısa metin ve panel içi adres: "Yeni sipariş #1234 · 1.250 ₺" gibi. Müşteri adı, adresi, telefonu yazılmaz. Metinler `lib/notifications/messages.ts` kataloğundan gelir. (Web push yükü uçtan uca şifrelidir; yine de kilit ekranında görünür.)

6. **Gönderim.** `web-push` paketi, platform geneli tek VAPID anahtar çifti (`STAFF_PUSH_VAPID_PUBLIC_KEY`, `STAFF_PUSH_VAPID_PRIVATE_KEY`, `STAFF_PUSH_VAPID_SUBJECT`); üst panel mağaza ortamına geçirir. Anahtar yoksa push kapalıdır, panel bunu "bu sunucuda kapalı" diye gösterir. Gönderim iş akışı adımındadır; push geri alınamaz, bu yüzden adımın compensation'ı yalnız durum kaydını geri alır (gönderilmiş bildirimi geri çağırmaz).
   - **Ortak anahtar çiftinin bedeli (güvenlik incelemesi B3, PR #731; kabul edildi):** tek çift bütün mağazalarda ortaktır ve özel anahtar her mağazanın ortamında durur. Bir mağazanın sunucusu ele geçirilirse anahtarla başka mağazaların cihazlarına da push gönderilebilir; bunun için o cihazın abonelik adresi ve anahtarları da gerekir, onlar ise her mağazanın kendi veritabanında şifreli durur (adres tahmin edilemez). Anahtarı değiştirmek (döndürmek) bütün mağazalarda bütün abonelikleri geçersiz kılar: her personelin tarayıcısı yeniden kaydolmalıdır (eski abonelikler hata döner; 404/410 hemen, öteki hatalar beş başarısız gönderimde düşer). Bugün bu kabul edilir: tek çift üst panelden kolay dağıtılır, push yükünde müşteri kişisel verisi yoktur (§5). İleride seçenek: mağaza başına anahtar çifti (üst panel mağaza kurulurken üretir ve yalnız o mağazanın ortamına yazar); bir mağazanın sızıntısı ya da döndürmesi yalnız o mağazayı etkiler.
   - **Abonelik adresi (B1):** yalnız push servislerinin kanonik https adresi alınır (`new URL(adres).href === adres`; boşluk, ters bölü, kullanıcı bilgisi, port, IP ve sunucu adında `%` reddedilir); `web-push`'a ve şifreli kayda bu kanonik biçim gider, gönderimden önce yeniden denetlenir.
   - **Cihazın ömrü (B2):** parola değişimi ya da sıfırlaması, diğer oturumları kapatma, 2FA sıfırlama ya da kapatma ve rol değişiminde kişinin bütün cihazları silinir; 90 gün tarayıcının son kaydından (`registered_at`) sayılır, başarılı push süreyi uzatmaz (`last_seen_at` yalnız gösterim içindir). Mağaza personel 2FA'sını zorunlu tutuyorsa 2FA kurmamış personele push gitmez.

7. **Yeni personel uyarıları:** `orders.canceled` (sipariş iptal edildi) ve `returns.requested` (iade talebi geldi); bugün yalnız müşteriye mesaj gidiyordu. İkisi de herkesin gördüğü uyarılar listesine girer.

8. **Telefon ekranları alan alan iyileşir** (ayrı PR'lar): sipariş (detayda alta yapışık sıradaki adım çubuğu, kargo penceresi), ürün/stok/fiyat (telefonda hızlı düzenleme; aramaya EAN/barkod), özet ve müşteri. Değişiklikler `apps/panel` içinde kalır; ortak `packages/admin-ui` desenleri bu işte değişmez.

9. **2. aşama: App Store ve Google Play.** Ayrı ek ile karara bağlanır; buradaki yön:
   - Capacitor kabuğu. Uzak adresi açan kabuk (`server.url`, `allowNavigation`) elendi: Capacitor belgeleri ikisi için "not intended for use in production" diyor; Apple 4.2 ("yeniden paketlenmiş web sitesi") riski de en yüksek yol.
   - Gerçekçi yol: panel kodu uygulamaya gömülür (Vite SPA). Bu, personel için bearer girişini gerektirir ve adr/0022 §4, adr/0040 (step-up penceresi yalnız çerezli oturumda) ve adr/0091'in (mağaza başına köken, çerez) varsayımlarını aşar. Gerekenler: merkezi API istemcisi (bugün ~600 `sdk.client.fetch` ve ~25 ham `fetch` aynı kökeni varsayar), kısa ömürlü erişim + dönen yenileme + iptal (adr/0004'ün açık maddeleri), bearer için step-up tasarımı, mağaza seçimi, CORS'a uygulama kökeni, Turnstile/PoW yolu. Auth alanı olduğu için Deniz ile ortak karar ve `security-reviewer` şarttır.
   - Yerel özellikler (4.2'ye karşı ve işe yarar): FCM/APNs push (`staff_push_device.kind = "fcm"`, aynı modül), kamerayla barkod, Face ID kilidi.
   - **Ortak Firebase servis hesabının bedeli (güvenlik incelemesi M1, PR #738; kabul edildi):** B3'teki VAPID çifti gibi tek servis hesabı (`STAFF_PUSH_FCM_SERVICE_ACCOUNT`) bütün mağazalarda ortaktır ve anahtarı her mağazanın ortamında durur. Etki alanı: bir mağazanın sunucusu ele geçirilirse anahtarla platform uygulamasının **her** cihazına (başka mağazaların personeli dahil) push gönderilebilir; bunun için cihazın FCM jetonu gerekir, jetonlar her mağazanın kendi veritabanında şifreli durur. Yetki en aza indirilir: yalnız bu iş için ayrı servis hesabı, yalnız `cloudmessaging.messages.create` (özel rol; olmazsa en çok `roles/firebasecloudmessaging.admin`); Firebase'in varsayılan `firebase-adminsdk-*` hesabı ve anahtarı asla (docs/08, `env.example`). Anahtarı iptal edip yenilemek uygulama jetonlarını geçersiz kılmaz (jeton cihaza ve projeye bağlıdır), yalnız ortak ayar değişir. Bugün kabul edilir: tek hesap üst panelden kolay dağıtılır, push yükünde müşteri kişisel verisi yoktur (§5). İleride seçenek: anahtarı yalnız üst panel tutar, mağazalar gönderimi imzalı `/tenant-api` çağrısıyla üst panele yaptırır; bir mağazanın sızıntısı anahtarı açmaz, üst panel mağaza başına hız sınırı ve denetim kaydı koyar.
   - **Uygulama tarafı kurallar (M1; uygulama bunları uygular):** (1) FCM konu (topic) aboneliği yok: uygulama hiçbir konuya abone olmaz; sızan anahtarla konuya gönderilen tek mesaj bütün cihazlara ulaşamaz, gönderen her cihazın jetonunu bilmek zorunda kalır. (2) Bildirime dokununca açılan `data.url` yalnız `/` ile başlayan panel içi yol olarak alınır (`//`, şema, `\`, denetim karakteri reddedilir) ve gömülü panelin yönlendiricisine verilir; dış adres, `javascript:` ya da derin bağlantı açılmaz. Yol geçersizse bildirimler sayfası açılır.
   - **FCM yanıtları (L1, I1, I3):** kota (429, `QUOTA_EXCEEDED`), `UNAVAILABLE`, `INTERNAL`, 5xx ve kopan bağlantı cihazın hatası sayılmaz (`unsent`); 429 ya da `Retry-After` gelince o cihazın bu turdaki kalan gönderimleri atlanır; bir turda cihaza en çok bir hata yazılır. `INVALID_ARGUMENT` yalnız `message.token` alanını gösteriyorsa jeton bozuk sayılıp cihaz silinir, yoksa sunucunun mesajıdır (`unsent`). İki istek de yönlendirmeyi reddeder (`redirect: "error"`).
   - **Açık (takip PR'ı):** başka bir personelin cihaz kaydını devralan kayıt için denetim kaydı (`staff_push.device_taken_over`, iki kullanıcı kimliği, jeton yok; L2) ve FCM yanıt gövdesinin sınırlı okunması (en çok ~8 KB, I2).
   - Tek uygulama, platformun geliştirici hesabından; mağaza sahibi girişte mağazasını seçer (Apple 4.2.6 bu modele izin verir).

## Kapsam dışı

- Müşteri (alışveriş) mobil uygulaması: F19'daki yeri değişmez (docs/03).
- Çevrimdışı panel, arka planda veri eşitleme.
- Mağaza başına markalı yönetim uygulaması.
- Panelde müşteriyle canlı yazışma (bugün iletişim mesajlarına `mailto:` ile cevap verilir).

## Sonuçlar

- Mağaza sahibi yeni siparişi, iptali, iadeyi ve düşük stoğu telefonda anında görür; bildirime dokununca ilgili sayfa açılır.
- Zil uyarısı eklemek isteyen her iş `createFeedAlerts()` kullanır; push kendiliğinden gelir.
- Yeni kişisel veri (cihaz abonelikleri) envantere girer, saklama süresi bellidir.
- `web-push` bağımlılığı ve üç yeni ortam değişkeni.
- 2. aşama, auth modelinde gerçek bir değişiklik ister; 1. aşamanın parçaları (cihaz modülü, bildirim katalogu, telefon ekranları) olduğu gibi yeniden kullanılır.

## Ek 2026-12-11: üst panel PWA ve bildirim

Sahip kararı (2026-12-11): üst panel (`apps/control-plane-panel`) de telefona kurulur ve platform personeline kritik olaylarda push gönderir. Mağaza panelinin 1. aşaması örnek alınır; App Store ve Google Play yoktur, yalnız PWA.

1. **Kendi VAPID çifti.** `CP_PUSH_VAPID_PUBLIC_KEY`, `CP_PUSH_VAPID_PRIVATE_KEY`, `CP_PUSH_VAPID_SUBJECT` (üçü birden ya da hiçbiri; yoksa push kapalı, panel söyler). Mağazaların `STAFF_PUSH_VAPID_*` çifti hiç okunmaz: bir mağazanın ayarlarından sızan anahtar platform personeline push imzalayamaz.
2. **Cihaz kaydı.** Modül `cp-push`, tablo `cp_push_device`: abonelik zarf şifrelemeyle mühürlü (`CP_MASTER_KEY`, personele bağlı; anahtar döndürmede yeniden sarılmaz, açılmayan mühür sonraki gönderimde cihazı düşürür), adresin anahtarlı özeti (`CP_HASH_KEY`) tekil arama için. Uçlar `/admin/cp/me/push-devices` (her rol, yalnız kendi cihazı; başkasınınki 404), kişi başı en çok 10 cihaz, deneme push'u `push_test` sınırıyla (15 dakikada 5). Service worker yenilemesi (`old_endpoint`) yalnız çağıranın kendi cihazı için alınır: eski kayıt onunsa ya da eski kayıt yokken yeni adres zaten onunsa.
3. **Bağlanan olaylar** (tek giriş `notifyStaff`/`notifyStaffLater`, `lib/cp-push/notify.ts`; asla tetikleyen olayı bozmaz, hata yalnız kodla loglanır; bir koruma testi başka gönderim yolunu engeller): mağaza erişilemez oldu (3 ardışık yoklama hatası, kesinti başına bir kez), kurulum/yedek/yükseltme/geri dönüş işi başarısız, ödeme gecikti (`past_due`) ya da ödeme nedeniyle kısıtlandı, yeni destek talebi ve mağazanın talebe yanıtı. Push metni yalnız olay türü, mağaza adı ve Mağaza No taşır.
4. **Rol süzgeci.** Gruplar `operations`, `health`, `billing`, `support`; her grup, açtığı panel sayfasının route table satırını izler (ör. kurulum işleri yalnız owner ve operator). Kayıtta ve grup değişikliğinde rolün görmediği grup reddedilir (`cp.push_groups_invalid`), gönderimde yeniden süzülür; pasif, 2FA bekleyen ya da artık personel olmayan kişiye gitmez.
5. **Yaşam döngüsü.** Cihazlar `registered_at`'ten 90 gün sonra silinir (`cp-push-retention`, gece 03:17); oturumları kapatan her güvenlik değişiminde (2FA kapatma/yeniden kurma, sıfırlama, diğer oturumları kapatma, pasifleştirme, yeniden etkinleştirme, acil durum oturum kapatma `cp:end-sessions`; silinen cihaz sayısı denetim kaydına `push_devices` olarak yazılır) ve rol değişiminde kişinin bütün cihazları silinir. Push servisinin 404/410'u ya da art arda 5 başarısız gönderim satırı düşürür. KVKK envanteri §5'e satır eklendi.
6. **Mobil ağdan erişim uyarısı.** Üst panel nginx'te IP izin listesi (`cp-allow.conf`) arkasındadır ve canlıda önüne Cloudflare Access konacak (docs/25 §1.2). Telefon mobil ağdayken adresi listede olmadığı için paneli açamaz; bildirime dokunmak da boş sayfa verir. Telefondan kullanım için ya Cloudflare Access personelin kimliğiyle açılır, ya da personel VPN'le gelir. **IP listesini Cloudflare'in adres aralıklarına açmak tek başına asla yetmez:** başka biri kendi Cloudflare hesabında bir alan adını bizim sunucumuza yönlendirip Access'i hiç geçmeden aynı aralıklardan gelir. Access yolu seçilirse şu üçünden biri zorunludur:
   - **Cloudflare Tunnel (önerilen):** sunucuda `cloudflared` dışarıya bağlanır, içeriye port açılmaz; `cp-allow.conf` dışarıya kapalı kalır (yalnız `cloudflared`'in yerel adresi), üst panele yalnız tünelden (Access'i geçmiş istek) ulaşılır.
   - **Access JWT doğrulaması:** her istekte `Cf-Access-Jwt-Assertion` başlığı ekibin JWKS anahtarlarıyla, `aud` (uygulamanın AUD etiketi) ve `iss` (`https://<ekip>.cloudflareaccess.com`) denetlenerek doğrulanır; nginx `auth_request` ile ya da üst panelin önünde bir ara katmanla. Başlıksız ya da geçersiz istek reddedilir.
   - **Authenticated Origin Pulls, bölgeye özel sertifikayla:** nginx yalnız bizim bölgemize yüklenmiş istemci sertifikasını taşıyan bağlantıyı kabul eder (Cloudflare'in herkese ortak sertifikası yetmez, onu her Cloudflare hesabı sunar).

   Access arkasında manifest, ikonlar ve `sw.js` da Access çerezi ister; kurulumun ve service worker yenilemesinin Access oturumuyla çalıştığı gerçek cihazda denenir. Sunucunun push servislerine (FCM, Apple, Mozilla, Windows) çıkışı da doğrulanmadı.

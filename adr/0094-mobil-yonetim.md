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
   - Push servisi 404/410 dönerse kayıt silinir; geçici hatalar sayılır, eşik aşılınca silinir. 90 gün görülmeyen cihaz gecelik saklama işinde silinir. Personel ekipten çıkarılınca (`staff-remove-member`) cihazları silinir. Çıkış yapan cihaz kendi kaydını siler.
   - KVKK envanteri §4'e satır eklenir.

5. **Push yükünde müşteri kişisel verisi yoktur.** Başlık, kısa metin ve panel içi adres: "Yeni sipariş #1234 · 1.250 ₺" gibi. Müşteri adı, adresi, telefonu yazılmaz. Metinler `lib/notifications/messages.ts` kataloğundan gelir. (Web push yükü uçtan uca şifrelidir; yine de kilit ekranında görünür.)

6. **Gönderim.** `web-push` paketi, platform geneli tek VAPID anahtar çifti (`STAFF_PUSH_VAPID_PUBLIC_KEY`, `STAFF_PUSH_VAPID_PRIVATE_KEY`, `STAFF_PUSH_VAPID_SUBJECT`); üst panel mağaza ortamına geçirir. Anahtar yoksa push kapalıdır, panel bunu "bu sunucuda kapalı" diye gösterir. Gönderim iş akışı adımındadır; push geri alınamaz, bu yüzden adımın compensation'ı yalnız durum kaydını geri alır (gönderilmiş bildirimi geri çağırmaz).

7. **Yeni personel uyarıları:** `orders.canceled` (sipariş iptal edildi) ve `returns.requested` (iade talebi geldi); bugün yalnız müşteriye mesaj gidiyordu. İkisi de herkesin gördüğü uyarılar listesine girer.

8. **Telefon ekranları alan alan iyileşir** (ayrı PR'lar): sipariş (detayda alta yapışık sıradaki adım çubuğu, kargo penceresi), ürün/stok/fiyat (telefonda hızlı düzenleme; aramaya EAN/barkod), özet ve müşteri. Değişiklikler `apps/panel` içinde kalır; ortak `packages/admin-ui` desenleri bu işte değişmez.

9. **2. aşama: App Store ve Google Play.** Ayrı ek ile karara bağlanır; buradaki yön:
   - Capacitor kabuğu. Uzak adresi açan kabuk (`server.url`, `allowNavigation`) elendi: Capacitor belgeleri ikisi için "not intended for use in production" diyor; Apple 4.2 ("yeniden paketlenmiş web sitesi") riski de en yüksek yol.
   - Gerçekçi yol: panel kodu uygulamaya gömülür (Vite SPA). Bu, personel için bearer girişini gerektirir ve adr/0022 §4, adr/0040 (step-up penceresi yalnız çerezli oturumda) ve adr/0091'in (mağaza başına köken, çerez) varsayımlarını aşar. Gerekenler: merkezi API istemcisi (bugün ~600 `sdk.client.fetch` ve ~25 ham `fetch` aynı kökeni varsayar), kısa ömürlü erişim + dönen yenileme + iptal (adr/0004'ün açık maddeleri), bearer için step-up tasarımı, mağaza seçimi, CORS'a uygulama kökeni, Turnstile/PoW yolu. Auth alanı olduğu için Deniz ile ortak karar ve `security-reviewer` şarttır.
   - Yerel özellikler (4.2'ye karşı ve işe yarar): FCM/APNs push (`staff_push_device.kind = "fcm"`, aynı modül), kamerayla barkod, Face ID kilidi.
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

## Ek 2026-12-11: 2. aşama kararları (uygulama girişi)

> **Durum: kabul edildi (sahip, 2026-12-11).** Sahip kararları kesindir; "tasarım" maddeleri en küçük güvenli seçenek olarak bu ekte seçildi. Bu ek yalnız arka ucu kapsar (mağaza backend'i ve üst panel); uygulama kabuğu, merkezi API istemcisi ve Keychain/Keystore saklaması ayrı PR'lardır. Deniz'e PR'da bilgi notu düşülür, onayı beklenmez (sahip).

### 1. Sahip kararları

1. **Oturum:** 15 dakikalık erişim belirteci (sessizce yenilenir) + **dönen yenileme belirteci**. Oturum ömrü **30 gün, kayan**: her yenileme süreyi baştan başlatır. Çıkışta, şifre değişince, "diğer oturumları kapat"ta ve personel ekipten çıkarılınca biter. Eski bir yenileme belirtecinin yeniden kullanılması oturumun bütün zincirini (ailesini) bitirir.
2. **Yeniden doğrulama penceresi:** riskli işlemlerde (şifre, 2FA kodu, sonra Face ID'nin açtığı sır) **4 saat, yalnız uygulamada**. Web paneli 15 dakikada kalır (adr/0040 Ek 2026-12-07 çerezler için değişmez). Katı işlemler (`requireStrictReauth`) uygulamada da her seferinde taze kanıt ister.
3. **Mağaza seçimi e-postayla:** giriş kapısı (üst panel, adr/0091) e-postanın bağlı olduğu mağazaları listeler; seçim uygulamada hatırlanır, birden çok mağaza desteklenir. Yanıt e-postanın var olup olmadığını söylememelidir.
4. Uygulama adı "Quant Ticaret Panel"; sahibin bireysel Apple/Google geliştirici hesapları.

### 2. Belirteçler (mağaza backend'i)

- **Erişim belirteci = Medusa'nın kendi JWT'si.** `jwtSecret` ile imzalı, Medusa'nın alanlarıyla (`actor_id`, `actor_type: "user"`, `auth_identity_id`, `auth_provider`, `mfa_enabled`, `mfa_challenge_completed_at`, `app_metadata.user_id`), `exp` = 15 dakika, rastgele `jti` ve oturum kimliği `qt_app_session`. Medusa 2.22.7'de doğrulandı (kaynak, `framework/dist/http/middlewares/authenticate-middleware.js`): bearer `jsonwebtoken.verify` ile doğrulanır, `ignoreExpiration` açıkça `false`, yani belirteç başına `exp` geçerlidir; doğrulanan yükün tamamı `auth_context` olur, böylece `qt_app_session` imzalı bir alandır. Bugünkü `authenticate("user", ["bearer"])` uçları değişmeden çalışır; Medusa'nın 2FA denetimi (`mfa_enabled` varsa `mfa_challenge_completed_at` şart) aynen işler. `jwtExpiresIn` (1 gün) Medusa'nın kendi belirteçleri için değişmez.
- **Yenileme belirteci:** `qta1.<oturum>.<256 bit rastgele>`; sunucuda yalnız anahtarlı özeti (`hashPii`, `PII_HASH_KEY`, bağlam `staff-app-refresh`) durur; yenilemede satır bu HMAC özetiyle SQL eşitliğiyle bulunur (sabit zamanlı karşılaştırma yok ve gerekmez: 256 bit rastgele sırrın anahtarlı özetinden zamanlama bir şey öğretmez). Belirteç hiçbir workflow girdisine, çıktısına, loga ya da denetim kaydına girmez (rota üretir, workflow'a yalnız özet gider).
- **Yeni modül `staff-app-session`, tablo `staff_app_session`** (bir satır = bir oturum = bir aile): `user_id`, `auth_identity_id`, `refresh_hash` (güncel), `previous_hash` (bir önceki), `device_label` (en çok 60 karakter, uygulamanın verdiği "iPhone 15" gibi), `mfa_enabled`, `mfa_completed_at` (girişteki değer, her erişim belirtecine kopyalanır), `opened_at` (kimlik bilgisinin son kanıtlandığı an: giriş ya da bu oturumdan yapılan şifre değişikliği), `last_used_at`, `expires_at`, `revoked_at`, `revoked_reason` (`logout` | `password_change` | `end_others` | `staff_removed` | `reuse` | `mfa_reset` | `mfa_disabled`).
- **Döndürme:** tek SQL koşullu güncelleme (`WHERE id = ? AND refresh_hash = ? AND revoked_at IS NULL AND expires_at > now()`): `previous_hash` ← eski, `refresh_hash` ← yeni, `expires_at` ← şimdi + 30 gün. Aynı anda gelen iki yenilemeden yalnız biri kazanır.
- **Yeniden kullanım:** sunulan belirteç `previous_hash` ise oturum `reuse` gerekçesiyle hemen biter ve denetim kaydına düşer (çalınan belirteçle önce yenileyen saldırgan ya da meşru uygulama: hangisi ikinci gelirse aile ölür). Ne güncel ne bir önceki olan belirteç yalnız 401 alır, oturumu bitirmez: oturum kimliğini bilen ama sırrı bilmeyen biri başkasının oturumunu düşüremesin. Bekleme payı (grace) yok: uygulama yenilemeyi tek uçuşta (single-flight) yapar; yanıtı kaybolan yenileme yeniden giriş ister (bilinen bedel).
- **Her istekte iptal denetimi:** `qt_app_session` taşıyan her `/admin/*` ve `/auth/app-*` isteğinde oturum satırı birincil anahtarla okunur; bitmiş, süresi geçmiş, başka kişiye ait ya da bulunamayan oturum 401 `staff_app.session_ended`. Önbellek yok: iptal bir sonraki istekte geçerlidir (15 dakikalık `exp` beklenmez). **Derinlemesine savunma (güvenlik incelemesi, PR #735 O2):** oturumun `opened_at`'i kimliğin `password_changed_at`'inden (saniye) önceyse ya da giriş kimliği silinmişse oturum, bitirilmesi başarısız olmuş olsa da reddedilir; şifre değişikliğinin zamanı birkaç saniye süreç içinde tutulur (`password-epoch-cache`, değişiklik aynı süreçte hemen unutulur). Yenilemede aynı denetim önbelleksiz yapılır, ayrıca kişinin rolü olmalıdır (`roleOf` null değil); tutmayan oturum döndürülmeden biter (`password_change` ya da `staff_removed`).

### 3. Uçlar

Üç parçalı yollar (`/auth/app/session`) Medusa'nın `/auth/:actor_type/:auth_provider` ara katmanlarına düşerdi (doğrulandı: `validateScopeProviderAssociation` her eşleşen yolda çalışır); bu yüzden yollar iki parçalıdır, `/auth/support-access` gibi.

| Uç | Kimlik | Ne yapar |
| --- | --- | --- |
| `POST /auth/app-session` | Medusa'nın girişte verdiği bearer (şifre + 2FA'dan sonra) | Oturum açar: `{ access_token, refresh_token, expires_in, session_id }`. Kaynak belirteç 10 dakikadan eski olamaz, kendisi bir uygulama belirteci olamaz (çalınan bir *uygulama* erişim belirteci yeni aile açamaz; düz Medusa belirteci açabilir, bkz. §7.1), tek kullanımlıktır (SHA-256 özeti paylaşılan sayaçta 10 dakika; ikinci kullanım 401) ve kimliği var, şifre değişikliğinden sonra verilmiş, kişinin rolü olmalıdır. Gövde: `device_label` (isteğe bağlı). |
| `POST /auth/app-refresh` | gövdede `refresh_token` | Döndürür: yeni çift; yeniden kullanımda aile biter. |
| `DELETE /auth/app-session` | uygulamanın erişim belirteci | Çıkış: oturum `logout` ile biter. Erişim belirteci süresi geçmişse uygulama önce yeniler. |

- **Giriş akışı (adr/0040 §2 değişmez):** `POST /auth/user/emailpass` → (2FA varsa) `POST /auth/mfa/challenges/:id/verify` (kod bir kez, `signInCodeOnce`) → `POST /auth/app-session`. Ekip 2FA zorunluysa ve kişi kurmamışsa oturum açılır ama koruma katmanı yalnız kurulum uçlarına geçirir (web'deki gibi); kurulumdan sonra yeniden giriş.
- **Turnstile/PoW:** uygulamanın kökeni (`capacitor://localhost`, `https://localhost`) Turnstile alan adı olamaz. Personel girişi bugün de iş kanıtı yedeğini (`X-Turnstile-Fallback`, `fraud/challenge`) her zaman kabul ediyor (`turnstileOutcome` ilk dal); uygulama bunu çözer. Ama kanıt yalnız Cloudflare cevap veremeyince isteniyordu; belirteçsiz uygulama 428 `fraud.turnstile_required` alıp kalıyordu. Bu yüzden `staff_login` kapısı, kökeni `STAFF_APP_ORIGINS`ta olan belirteçsiz isteğe aynı yedek kanıtı ister (aynı adres sayacı, `fallback: "turnstile_unavailable"` işaretiyle; `api/http/staff-app-fallback.ts` `fromStaffApp`); müşteri kapıları ve diğer personel kapıları değişmez. Kökeni betik de yazabilir: o da aynı kanıtı öder; bu yüzden uygulama yolu daha zor başlar ve kapı genelinde sayılır (§7 madde 3). Bedeli: iş kanıtı Turnstile'dan zayıftır; adres başına hız sınırı, 5 denemeden sonraki zor kanıt, kimlik başına giriş kilidi ve 2FA arkada durur. Sonra: App Attest / Play Integrity (ayrı karar).
- **Hız sınırları:** `/auth/app-refresh` → `token_refresh` profili (IP başına 15 dakikada 60), `/auth/app-session` → `auth_default` (server-kit `authRouteKind`; eskiden giriş profiline düşerdi). Ek olarak `staff_app_refresh` (oturum ve adres başına 15 dakikada 20; oturum kimliği sır değildir, yalnız ona bağlı bir sayaç onu gören herkesin uygulamayı kilitlemesine izin verirdi) ve `staff_app_session` (kişi başına saatte 10 oturum açma).
- **CSRF:** bearer istekleri denetlenmez (değişmez). Uygulama kökenleri CSRF izin listesine **girmez**: çerez taşıyan istek bu kökenlerden gelirse reddedilir. Bulgu: `new URL("capacitor://localhost").origin` `"null"` döner; CSRF artık `"null"` kökeni hiçbir listeyle eşleştirmez.
- **CORS:** yeni ortam değişkeni `STAFF_APP_ORIGINS` (yalnız `capacitor://localhost` ve `https://localhost` kabul edilir; şema dışı değer açılışı durdurur). `medusa-config` bu kökenleri `adminCors` ve `authCors`'a ekler; `ADMIN_CORS`/`AUTH_CORS` http(s) kuralını korur. Üst panel her mağazanın ortamına yazar (`shop-env.ts`).
- **Diğer oturumlar ve şifre:** "diğer oturumları kapat" ve şifre değişikliği, isteği yapan uygulama oturumu dışındaki bütün uygulama oturumlarını da bitirir (web'de isteği yapan çerez oturumu kalır, burada isteği yapan uygulama oturumu kalır). Şifre değişikliğinde isteği yapan uygulama oturumu yeni şifreyi kanıtlamıştır: `opened_at`'i şimdiye alınır, sonra diğer uygulama oturumları web adımlarından önce biter (biri bitirilemezse yine de §2'deki denetim onu reddeder). Şifre sıfırlama bağlantısı hepsini bitirir. **2FA (güvenlik incelemesi, PR #735 O1):** sahip bir personelin 2FA'sını sıfırlayınca (`POST /admin/staff/members/:id/reset-mfa`) kişinin bütün uygulama oturumları sıfırlamadan önce biter (`mfa_reset`; bitirilemezse sıfırlama 5xx ile durur, sahip yeniden dener); kişi kendi 2FA'sını kapatınca (`DELETE /auth/mfa/factors/:id`, etkin etken) isteği yapan dışındaki uygulama oturumları değişiklikten önce biter (`mfa_disabled`, aynı katılıkla). Ekipten çıkarma workflow'unun ilk adımı hepsini bitirir (geri alınmaz: sonraki bir adım düşerse bedel yalnız yeniden giriştir; son adım yapay zekâ temizliği olarak kalır). `GET /admin/staff/me/sessions` uygulama oturumlarını da sayar.

### 4. Uygulamada yeniden doğrulama penceresi (4 saat)

- adr/0061'in mühürlü belirteci yerine **sunucudaki pencere deposu** (adr/0040 Ek 2026-12-07) uygulama oturumuna bağlanır: bağ `qt_app_session` (imzalı alan, `auth_context`'ten okunur; ham değil anahtarlı özeti saklanır), süre 4 saat, ayrı anahtar (`reauth-window-app:<user_id>`; web'in 15 dakikalık penceresinin Redis ömrünü kısaltmasın). Gerekçe: sunucu tarafı pencere iptal edilebilir (şifre, 2FA, rol değişikliği, ekipten çıkma `endAll` ile ikisini de kapatır); mühürlü belirteç süresi içinde geri alınamazdı. Yarış koruması (`epoch`) aynen geçerli.
- adr/0040 Ek'teki "bearer'da pencere yok" gerekçesi (Medusa belirtecinde oturum yok) uygulama belirteci için ortadan kalkar: belirteç oturuma bağlı, 15 dakikalık ve oturum her istekte denetleniyor. Düz Medusa bearer'ı (betikler, testler) yine penceresizdir.
- Kanıt yolları aynıdır (başlıklar, yanlış kanıt sayacı, TOTP tek kullanım). Face ID: uygulama, Keychain'de biyometriyle açılan şifreyi kanıt olarak gönderir; ayrı bir sunucu yolu yoktur (sonraki iş, ayrı karar).

### 5. Mağaza seçimi (üst panel)

- **Seçilen yol: e-postaya tek kullanımlık kod.** `POST /public/app-entry/code { email }` her durumda aynı yanıtı (`202 { sent: true }`) aynı en kısa sürede verir; e-posta bir mağazanın personelindeyse 6 haneli kod gönderilir (10 dakika, özetle saklanır, 5 deneme). `POST /public/app-entry/shops { email, code }` doğru kodda `{ shops: [{ code, name, panel_url }] }` döner; yanlış, süresi geçmiş ya da hiç gönderilmemiş kod aynı 400 `cp.app_entry_code_invalid`. Listeyi yalnız posta kutusunun sahibi görür.
- **Elenen:** "mağazayı seç, şifreyi mağazada gir": seçmek için listenin gösterilmesi gerekir, bu da e-posta → mağaza oracle'ıdır. "Mağaza kodunu yaz" (bugünkü web kapısı) sahip kararıyla değişti.
- **Dizin:** üst panel personel e-postasını bilmez (yalnız sahibin davet adresini bilir). Mağaza, personel e-postalarını imzalı uçla bildirir (`PUT /tenant-api/v1/staff-directory`, saatlik iş + personel değişikliğinde); üst panel e-postaları **saklamaz**, `CP_HASH_KEY` ile anahtarlı özetini (`cp_staff_directory`: `tenant_id`, `email_hash`) tutar, her bildirimde o mağazanın kümesini değiştirir. Kapalı ya da kurulmakta olan mağaza listelenmez.
- **Erişim:** `cp.<platform>` Cloudflare Access arkasındadır; SES kancaları gibi `/public/app-entry/*` için atlama kuralı gerekir (altyapı adımı). Uçların CORS'u yalnız uygulama kökenlerine açıktır. Hız sınırı: IP başına saatte 20 kod isteği, e-posta özeti başına saatte 3; kod denemesi IP başına 15 dakikada 30.
- Web'deki `panel.<platform>` sayfası değişmez (adr/0091 Ek §4.3: sunucuya sormaz).

### 6. Denetim, KVKK, belgeler

- **Denetim kaydı (`system`):** `staff_app.session_opened` (cihaz etiketi), `staff_app.session_ended` (gerekçe), `staff_app.refresh_reused`. Yenileme her seferinde yazılmaz (15 dakikada bir, gürültü); `last_used_at` yeter.
- **KVKK (§4):** `staff_app_session`: kullanıcı kimliği, cihaz etiketi, oluşturma/son kullanım/bitiş zamanları. IP tutulmaz (denetim kaydında zaten var). Saklama: bittikten (iptal ya da süre) 30 gün sonra gecelik saklama işinde silinir. Üst panelde `cp_staff_directory`: e-postanın anahtarlı özeti + mağaza; mağaza kapanınca ya da kişi ekipten çıkınca (sonraki bildirimde) düşer. Kod: Redis, 10 dakika.
- **docs/04:** "localStorage'da token yok" kuralına uygulama istisnası değil, açıklaması: uygulama belirteçleri yalnız Keychain/Keystore'da; erişim 15 dakika, yenileme dönen ve iptal edilebilir.

### 7. Kalan riskler

1. Uygulamanın erişim belirteci, oturum bitene kadar değil ama en çok bir istek gecikmesiyle durur (her istekte denetim); düz Medusa bearer'ı (girişte verilen 1 günlük belirteç) eskisi gibi kendi ömrünce geçerlidir; uygulama onu değiş tokuştan hemen sonra atar. **Bilinen risk:** "çalınan belirteç yeni aile açamaz" yalnız uygulama belirteçleri için doğrudur. Çalınan düz Medusa belirteci `/auth/token/refresh` ile (Medusa'nın kendi ucu; kullanıcı için bu PR'da kapatılmadı) taze bir belirtece çevrilebilir ve o da 10 dakika içinde bir uygulama oturumu açabilir; tek kullanım yalnız aynı belirtecin ikinci kez değişimini durdurur. Şifre değişikliği her ikisini de keser (`tokenAfterPasswordChange`, §2'deki denetim). Medusa yenilemesinin personel için kapatılması ayrı iştir.
5. Sahibin bir personelin uygulama oturumlarını onu ekipten çıkarmadan bitirecek ucu yok (bugün 2FA sıfırlama ya da çıkarma bitirir); takip işi.
2. 4 saatlik pencere açıkken çalınan bir cihaz kilidi açık hâlde sıradan hassas işlemleri yapabilir; katı işlemler yine kod ister.
3. İş kanıtı yedeği Turnstile kadar güçlü değildir ve `Origin` istemcinin beyanıdır: her betik uygulama kökenini yazıp personel girişinde Turnstile yerine iş kanıtı alabilir (güvenlik incelemesi, orta; `STAFF_APP_ORIGINS` tanımsızken kapalı). Kabul edilen risk; telafi önlemleri (2026-12-11): uygulama yolunda 21 bitten başlayan zorluk (adres başına basamaklar üstüne, tavan 24), adresten bağımsız kapı geneli sayaç (15 dakikada 200'ü aşınca yalnız `security.staff_app_fallback_spike` uyarısı; zorluğu artırmaz, çünkü bedelsiz kanıt istekleriyle gerçek kullanıcılara hizmet engellemeye dönüşürdü: sayaç alarm verir, asıl çözüm App Attest / Play Integrity), her kullanımın ayrı olayı (`security.staff_app_fallback`), Turnstile yedeği kanıtının isteyen adrese bağlı imzası (docs/04 §Kimlik doğrulama). Herkese açık yayından önce App Attest / Play Integrity şart; canlıda `STAFF_APP_ORIGINS` bu önlemler birleşmeden açılmaz (docs/25).
4. Dizin saatlik eşitlenir: yeni personel en geç bir saat sonra listede görünür, çıkarılan en geç bir saat sonra düşer (çıkarılan kişinin mağaza girişi zaten kapanır; yalnız listede görünür).
5. Hedefli kilitleme: bir personelin e-postasını bilen biri, saatte 3 kod isteğini harcayıp her kodu 5 yanlış denemeyle yakarak o kişinin uygulamadan mağaza listesini almasını geciktirebilir (veri sızmaz; mağaza girişi ve web paneli etkilenmez). Takipte e-posta özeti başına deneme sınırı ve yakılan kod için denetim kaydı eklenecek.
6. Ele geçirilmiş bir mağaza, dizin bildirimine istediği e-postayı koyarak kendini o kişinin listesine ekletebilir (yalnız kendi `tenant_id`'si için yazabilir; başka mağazayı listeden çıkaramaz). Hafifletme: uygulama seçim ekranında mağaza kodunu ve panel adresini belirgin gösterir; kişi tanımadığı mağazaya girmez, giriş yine o mağazanın kendi şifre ve 2FA'sını ister.

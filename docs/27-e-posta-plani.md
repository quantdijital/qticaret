# E-posta planı: gönderim, işlem, pazarlama, kurumsal e-posta

> Durum: **taslak; kararlar önerildi (Oğuzhan, 2026-11-30), ADR: `adr/0090-e-posta-uc-katman-ses-tenant.md`.** Kod yok. Sahip kararları bize bıraktı; iki makul senaryo olan yerde ikisi de bir soyutlamanın ya da ayarın arkasında tutulur.
> Kod envanteri `origin/dev` (2026-11-30) üzerinden. Kaynaklar §11'de.
> Alan: işin çoğu backend ve üst panelde (`apps/control-plane`), Deniz'in ağırlık merkezi. Her dilimde başlamadan önce dallarına ve açık PR'larına bakılır, PR'da ona not düşülür.

## 1. Kısa özet

E-posta dört katmanda ele alınır; hepsi bizim panelimizden yönetilir:

| Katman | Ne | Kime ne kadar |
|---|---|---|
| 1. Gönderim altyapısı | Amazon SES tenant (eu-central-1), tek AWS hesabı bizde, üst panel rölesi | mağaza görmez |
| 2. İşlem e-postaları | sipariş alındı, kargoda, teslim, fatura… | ücretsiz, adil kullanım 10.000/ay |
| 3. Pazarlama | sürükle-bırak editör, kampanya, hazır otomasyonlar | giriş paketinde 5.000/ay; ek 10.000 = 99 TL |
| 4. Kurumsal e-posta | `info@magaza` yönlendirme + isteğe bağlı posta kutusu | yönlendirme her pakette ücretsiz; 3 kutu (5 GB) dahil, ek kutu 25–30 TL/ay |

Bütçe sınırı: ürün yılda ~20.000 TL'ye satılıyor; mağaza başı e-posta maliyeti hedefi yılda birkaç yüz TL (fiyatın ~%2–3'ü). §7'deki tabloya göre ~480 TL/yıl.

## 2. Bugün nasıl gidiyor

- **Gönderim:** tek yol `workflows/messaging/deliver.ts` (kanal → bastırma → izin → kota → Medusa `createNotifications`). Sağlayıcı `modules/notification-email`; taşıyıcılar `lib/messaging/email/transports.ts`, `shop-transport.ts`:
  - **Resend API** (canlı),
  - **Mailpit** (geliştirme),
  - **mağazanın kendi SMTP'si** (isteğe bağlı; panelden girilir, nodemailer; adr/0036 ek 2026-11-10).
- **Kendi SMTP sunucumuz yok.** Mailpit yalnız yerel yakalayıcıdır.
- **Şablonlar:** 39 şablon (`workflows/messaging/loaders/index.ts`), TS fonksiyonu (`lib/messaging/templates/*.ts`, adr/0036 §3). Düzenlenebilen yalnız metin: `message_template_text` (açık/kapalı, konu, ön başlık, başlık, giriş, SMS). Gövde ve düzen düzenlenemez. Dil: adr/0089 kardeş satır (tr/en).
- **Gönderen alan adı:** `sender_domain` (Resend), panel `sender-domain-card.tsx` (SPF/DKIM/DMARC, Doğrula). adr/0036 güvenlik eki "her mağazaya ayrı Resend hesabı" diyor; bunu üst panelden kuran otomasyon yok.
- **Resend teslim raporları (canlı, tek ortak hesap; adr/0036 Ek 2026-12-11):** Resend'de tek webhook vardır, adresi üst panelin `POST /hooks/resend`'idir (sır üst panelin `RESEND_WEBHOOK_SECRET`'ı). Üst panel Svix imzasını doğrular; kalıcı geri dönüş ve şikâyeti gönderimin `tenant_id` etiketindeki mağazaya imzalı belgeyle iletir (`/hooks/control-plane/resend-report`, iç ağ). Mağaza aynı kodla bastırır. Mağazanın kendi `/hooks/resend`'i yalnız kendi Resend webhook'u olan mağaza için kalır.
- **Kota:** günlük e-posta 5.000, SMS 500 (`lib/messaging/email/quota.ts`), %80'de zil. E-posta kredisi ya da defteri yok.
- **Kampanya:** `modules/campaigns` + panel `features/bulk-messages/` (adr/0050): kitle, içerik (Sayfalar editörü belgesi, adr/0019), deneme, zamanlama, rapor; 2/sn; şikâyet %0,3 ya da kalıcı bounce %5 → otomatik durdurma; kişi bazlı izleme yok.
- **Otomasyon:** terk edilmiş sepet (`modules/cart-reminders`), stok geldi (`modules/back-in-stock`). Fiyat düşüşü yok.
- **İYS:** `message_consent.iys_status`, `workflows/messaging/iys-sync.ts` (Netgsm İYS).

**Neden taşınıyoruz:** Resend'de mağaza başına ayrı hesap açıp elle yönetmek ölçeklenmez; tek hesapta itibar ortak olur (bir mağazanın şikâyeti hepsini vurur). SES tenant itibarı mağaza başına izler, sorunlu mağazayı tek başına duraklatır ve ~7–10 kat ucuzdur. Pazarlama hakkını satabilmek için gönderimin bizim sayacımızdan geçmesi gerekir.

## 3. Katman 1: gönderim altyapısı

### 3.1 SES tenant düzeni
- **Tek AWS hesabı, bizim**, bölge `eu-central-1` (Frankfurt).
- Üst panel her mağaza için bir **SES tenant** ve bir **alan adı kimliği** (Easy DKIM, özel MAIL FROM) oluşturur; DNS kayıtları mağaza panelinde gösterilir (bugünkü `sender-domain-card` yerinde kalır, kaynağı değişir).
- **İki ortak configuration set:** `transactional` ve `marketing`. Mağaza kimliği message tag olarak eklenir (olaylar mağazaya göre ayrılır). Tenant başına ayrı configuration set açılmaz (kota 10.000/bölge).
- **Pazarlama `news.` alt alan adından** gider (`news.magaza.com`, kendi MAIL FROM'u): pazarlama itibarı işlem e-postasını vurmaz.
- **`SuppressionScope=TENANT`:** bir mağazada bounce olan adres başka mağazayı etkilemez.
- **Durdurma:** adr/0050 eşikleri (şikâyet %0,3, kalıcı bounce %5) yerinde kalır; ayrıca SES tenant duraklatma olayları (EventBridge "Sending Status Disabled") üst panelde yakalanır, mağazaya ve bize bildirim gider.
- **Yeni mağaza:** kademeli kota (ilk günlerde düşük, temiz gönderimle artar; yalnız pazarlama: gün 1–3 200, 4–7 1000, 8–14 3000/gün, sonra `CP_EMAIL_DAILY_CAP`; ayrıntı §9 "Röle sağlamlığı durumu"); kampanya listesinde **çift onay** (double opt-in).

### 3.2 Röle (üst panelde)
- İnce röle: **doğrula → kota → kuyruk (SQS) → gönderici.** İmzalı istek (adr/0085'teki `QT-ED25519-V1`), AWS anahtarı mağazaya inmez.
- Kota ve kredi gönderimden önce düşer; `List-Unsubscribe` ve bastırma tek yerde uygulanır.
- **Mağaza tarafında outbox + yeniden deneme:** `deliver()` iletiyi önce yerel tabloya yazar, işçi röleye iletir; üst panel kapalıysa kaybolmaz.

### 3.3 Sağlayıcı soyutlaması
`EmailTransport` arayüzü üç gerçekleme taşır; seçim mağaza ayarıdır (varsayılan SES):

| Sağlayıcı | Rol |
|---|---|
| SES (röle üzerinden) | varsayılan |
| Resend | yedek ve geçiş dönemi; SES hesabı askıya alınırsa tek ayarla dönülür |
| Mağazanın kendi SMTP'si | bugünkü ayar korunur; kendi sayacı, bizim kredimiz düşmez |

Hesap askısı tek arıza noktasıdır; yedek Resend (ya da ileride ikinci AWS hesabı) bu yüzden kalır.

### 3.4 Sandbox ve canlıya çıkış
- Geliştirme **SES sandbox**'ta (yalnız doğrulanmış alıcılar). Testler ve yerel ortam Mailpit'le sürer.
- **Canlı erişim (production access) şirket kurulduktan sonra** başvurulur; şirket henüz yok. Başvuru metnini biz hazırlarız (kullanım, bastırma, çıkış, şikâyet yönetimi). Onay haftalar sürebilir; bu sürede canlıda Resend devam eder.

## 4. Katman 2: işlem e-postaları

- **Ücretsiz**, adil kullanım 10.000/ay (aşan mağaza uyarılır, durdurulmaz; tekrarında görüşülür). Kredi düşmez.
- **Blok editör gövdeler için de** (§5.2'deki aynı editör): mağaza sipariş e-postasının düzenini değiştirebilir; zorunlu bloklar (sipariş özeti, yasal alt bilgi) silinemez.
- **Marka ayarları** (logo, renkler, alt bilgi) tek yerde girilir, bütün e-postalara uygulanır.
- **Bugünkü görünüm varsayılan kalır:** yayımlanmış biçim sözleşmesidir (adr/0066 ruhu). Mevcut 39 şablonun bugünkü çıktısı "Klasik" düzen olarak korunur; editöre geçmeyen mağaza fark görmez. Görünüm kilidi benzeri bir anlık görüntü testi bunu bekler.
- **Dil başına satır** (adr/0089): düzen ve metin dil başına kardeş satır; çevirisi yoksa Türkçe.
- **Ekibe özet e-postası** (2026-12-03, şablon `staff.summary`, işlem e-postası): dünün ya da geçen haftanın siparişi, cirosu, ortalama sepeti (geçen haftanın aynı günü/önceki haftayla), en çok satanlar, yeni müşteri sayısı ve bekleyen işler; haftalıkta günlük ciro çubukları ve kural tabanlı tek ipucu. Yapay zekâ çağrısı yok, kredi düşmez. **Varsayılan kapalı**; Ayarlar › Mesajlar › Ekip'te günlük / haftalık / ikisi, saat (Türkiye), haftalık gün ve "boş günlerde gönderme". Alıcı yalnız ekip: sahipler kendiliğinden, diğerleri Güvenlik › Hesabım'dan kendisi açar (dili de orada). Her bölüm alıcının rolünün okuyabildiği rapora göre süzülür; müşteri kişisel verisi girmez. Saatlik iş (`staff-summary`, :05) seçili saatten 4 saat sonrasına kadar gönderir; dönem kişi başına gönderimden önce tek SQL ile sahiplenilir (yeniden başlatmada ya da ikinci kopyada çift gönderim yok), gönderim başarısızsa geri bırakılır. Alt bilgide imzalı "Bu özeti kapat" bağlantısı (açınca onay sayfası, tıklayınca yalnız o kişinin özeti kapanır). "Şimdi bir örnek gönder" yalnız isteyenin adresine, 15 dakikada 3.

## 5. Katman 3: pazarlama

### 5.1 Hak, kredi, paket
- **Aylık hak:** giriş paketinde 5.000/ay; üst paketlerde daha fazla. Değerler kodda değil, **üst panel plan ayarı**.
- **Ek paket:** 10.000 e-posta = 99 TL (üst panel ayarı).
- **Kredi defteri:** `ai-credits` (adr/0085) genelleştirilir: aynı defter, `kind` alanıyla (`ai`, `email_marketing`). Önce aylık hak, sonra satın alınan paket düşer.
- **Kredi bitince yalnız kampanyalar durur**; işlem e-postaları ve otomasyonlar sürer (otomasyon da pazarlama hakkından düşer ama bitince "beklemede" olur, kampanya gibi durmaz; mağazaya zil).

### 5.2 Blok editör
- **Kendi panelimizde** kurulur, **MJML** ile işlenir (çıktı e-posta istemcilerinde güvenilir HTML).
- Bloklar: logo/başlık, metin, görsel, düğme, **katalogdan ürün ızgarası**, kupon, ayırıcı, sosyal bağlantılar, alt bilgi; ayarla açılan gelişmiş HTML bloğu (temizlenir, yalnız pazarlama).
- Önce kampanyalarda, sonra işlem e-postalarında.
- **B planı:** açık kaynak editör gömmek (GrapesJS + grapesjs-mjml ya da EasyEmail); lisans denetimi M3 başında yapılır. Belge biçimi bizim (blok JSON); editör değişse de kayıtlı e-postalar bozulmaz.
- Yapay zekâ metni (adr/0050'deki) blok editöre taşınır.

### 5.3 Hazır otomasyonlar (aç/kapa ayarı)

| Otomasyon | Durum | Varsayılan |
|---|---|---|
| Hoş geldin | yeni | kapalı |
| Terk edilmiş sepet | var (`cart-reminders`) | bugünkü ayar |
| Satın alma sonrası yorum isteği | yeni | kapalı |
| Geri kazanma (uzun süre almayan müşteri) | yeni | kapalı |
| Fiyat düşüşü (favorideki ürün) | yeni | kapalı |
| Stok geldi | var (`back-in-stock`) | bugünkü ayar |

Her otomasyonun gecikme ve kupon ayarı vardır; içerik blok editörde. Akış kurucu (flow builder) sonra.

### 5.4 Ölçüm
- **Toplu açılma/tıklama** oranı kampanya başına.
- **Kişi bazlı izleme yalnız izinle ve mağaza ayarıyla** (varsayılan kapalı; KVKK ve adr/0050 çizgisi).

### 5.5 İYS
Netgsm İYS yolu kalır; doğrudan İYS API seçeneği sonra eklenir (sağlayıcı ayarı).

## 6. Katman 4: kurumsal e-posta

### 6.1 Ücretsiz yönlendirme (her pakette)
- SES alımı (eu-central-1) ile `info@magaza.com` → mağaza sahibinin adresi.
- SPF yönlendirmede kırılır; `p=reject` gönderende Gmail reddeder. Çözüm: From'u **"Ad via Mağaza <yonlendirme@magaza.com>"** olarak yeniden yaz, **Reply-To** asıl gönderen, mağaza alan adıyla **DKIM**.
- MX kaydını biz alırız; bu yüzden **yalnız o alan adında posta kutusu olmayan mağazalar** (Google Workspace kullanan mağazada kapalı). Panel MX'i görünce uyarır.
- Yönlendirme ayrı bir tenant'tan gider (itibar ayrımı).

### 6.2 Posta kutusu (sağlayıcı soyutlaması, iki senaryo)
Panelde tek ekran: kutu ekle/sil, şifre, takma ad, kota. Sağlayıcı üst panel ayarıyla seçilir.

**Senaryo A (şimdi; sözleşme gerektirmez):** kendi **Mailcow**'umuz bir VDS'te.
- Giden posta SES rölesiyle.
- **Pilot, sınırlarla:** kutu başı günlük gönderim sınırı, giden rspamd taraması (ele geçirilen hesap spam'i), başka bölgeye yedek, izleme ve uyarı.
- 3 kutu (5 GB) pakete dahil; ek kutu 25–30 TL/ay.
- KVKK artısı: veri Türkiye'de.

**Senaryo B (şirket kurulunca):** bayi **Titan** ya da **OpenSRS** (API, beyaz etiket); isteğe bağlı **Google Workspace** premium (maliyet + pay). Ekran aynı kalır.

**Okuma:** kullanıcı postasını web postasında (Mailcow'da SOGo, B'de sağlayıcının web postası) ve mobil uygulamalarda okur; panel **tek tıkla bağlantı** verir. Panelde posta istemcisi yazılmaz.

## 7. Maliyet (1 $ ≈ 45 TL varsayımı)

| Kalem | Varsayım | Aylık |
|---|---|---|
| İşlem e-postası | ~1.200/ay, SES 0,10 $/1000 + tenant | ≈ 6 TL |
| Pazarlama hakkı | 5.000/ay | ≈ 25 TL |
| Mailcow 3 kutu | VDS + yedek ~1.500–2.000 TL/ay ÷ ~500 kutu | ≈ 10 TL |
| **Toplam** | | **≈ 40 TL/ay ≈ 480 TL/yıl (~%2,4)** |

SES: 1000 e-posta 0,10 $; tenant ayda 0,005 $ + 1000 e-posta 0,005 $. 1M ≈ 105 $. Ek paket 99 TL / 10.000 e-posta (maliyet ≈ 50 TL). Özel IP (ayda 15–25 $) şimdilik yok.

## 8. Hukuk kontrol listesi ve sahibin işleri

**Hukuk:**
- **İYS:** ticari ileti gönderen kayıtlı, onay İYS'de. Bilgilendirme iletileri (sipariş, kargo, fatura) kapsam dışı; içine reklam girerse ticari olur (blok editörde işlem e-postasına kupon bloğu uyarı verir).
- **KVKK:** pazarlama onayı ayrı; SES (Frankfurt), Titan/OpenSRS **yurt dışı aktarım** → avukata sorulur; `docs/kvkk-envanter.md` güncellenir.
- **Açılma ölçümü (M5):** toplu ölçüm varsayılan açık; piksel isteğinde IP saklanmaz ama anlık işlenir. AB (CNIL vb.) bunu onay gerektiren izleme sayabilir → varsayılanın açık kalması ve aydınlatma metni avukata sorulur.
- **RFC 8058** tek tıkla çıkış (var), çıkış hızla işlenir.
- **Gmail/Yahoo:** günde 5.000+ gönderende SPF, DKIM, hizalı DMARC; şikâyet < %0,3 (hedef %0,1).

**Sahibin işleri (kod dışı):**
- Şirketin kurulması.
- AWS canlı erişim başvurusu (metni biz hazırlarız).
- Bayi teklifleri (Titan, OpenSRS; Google Workspace bayiliği).
- Yurt dışı aktarım için avukat görüşü.

## 9. PR dilimleri (sıra)

| # | Dilim | Alan | Kabul ölçütü |
|---|---|---|---|
| M0 | Bu plan + adr/0090 | not | ADR kabul edilir; docs/20 satırı düzelir |
| M1 | Gönderim soyutlaması; üst panelde SES tenant + kimlik kurulumu; röle; mağazada outbox | backend, üst panel | Sandbox'ta doğrulanmış adrese SES'ten gider; röle kapalıyken ileti kaybolmaz, açılınca bir kez gider; Resend'e tek ayarla dönülür; AWS anahtarı mağaza ortamında yok; Mailpit geliştirme akışı değişmez |
| M2 | Krediler: aylık hak + paketler (`ai-credits` genelleştirmesi) | üst panel, panel | Hak bitince kampanya durur, işlem e-postası gider; çift düşüm yok (tekrarsızlık anahtarı); paket değerleri üst panel ayarı |
| M3 | Blok editör + MJML: önce kampanya, sonra işlem e-postaları | panel, backend | Editörü açmayan mağazanın e-posta çıktısı bugünküyle aynı (anlık görüntü testi); zorunlu bloklar silinemez; tr/en satırları |
| M4 | Otomasyonlar (hoş geldin, yorum isteği, geri kazanma, fiyat düşüşü) | backend, panel | Hepsi varsayılan kapalı; izinsiz alıcıya gitmez; aynı olayda çift ileti yok |
| M5 | Toplu ölçüm | backend, panel | Kişi bazlı satır yalnız ayar + izinle yazılır |
| M6 | Yönlendirme (SES alımı) | üst panel | `p=reject` gönderenden gelen posta Gmail'e ulaşır (From yeniden yazma + DKIM); MX'i başka sağlayıcıda olan mağazada açılamaz |
| M7 | Posta kutusu ekranı + Mailcow (A) | üst panel, panel, `infra/` | Kutu sınırı ve gönderim sınırı uygulanır; yedek başka bölgede; web postasına tek tıkla bağlantı |
| M8 | Bayi sağlayıcısı (B) | üst panel | Şirketten sonra; aynı ekran, sağlayıcı ayarla değişir |

### M1 durumu (2026-11-30, dal `oguzhan/e-posta-m1-ses`): uygulandı, PR açıldı; kalanlar aşağıda

**Yapılanlar**
- Ortak sözleşme: `packages/types/src/control-plane/email-relay.ts` (yollar, istek şeması 512 KB içerik sınırı, ret anahtarları, DNS kayıt şeması).
- Üst panel (commit c1ef932e3): `@aws-sdk/client-sesv2@3.1169.0` (pnpm-lock değişti); `lib/email-relay/` (SES arayüzü `ses-api.ts`, gerçek `ses-client.ts`, sahte `ses-fake.ts`, kurulum+geri alma `provision.ts`, röle `relay.ts`, SNS imza denetimi `sns.ts`, olay eşleme `events.ts`, ortam `env.ts`: `CP_EMAIL_SES=aws|fake`, `SES_*`, `SES_EVENTS_TOPIC_ARNS`, `CP_EMAIL_DAILY_CAP`); modül `email-sending` (göç `Migration20261130120000`: `email_sender`, `email_suppression` (adres yalnız anahtarlı özet), `email_relay_message` (yalnız kimlikler)); iş akışları `workflows/email/provision-sender.ts` (telafili), `ses-events.ts`; rotalar `POST /tenant-api/v1/email/send`, `GET /tenant-api/v1/email/sender`, `GET|POST /admin/cp/tenants/:id/email-sender`, `POST /hooks/ses` (izin listesine tam yol); hız profili `tenant_api_email` 300/dk; iş `jobs/email-senders.ts` (DKIM doğrulama, 35 gün budama). Birim testleri: `lib/email-relay/__tests__/` (115 test yeşil, rota tablosu testleri dahil).
- Mağaza: `EMAIL_TRANSPORT=relay` (CONTROL_PLANE_URL + TENANT_SIGNING_KEY ister; geliştirmede varsayılan Mailpit değişmedi); `lib/messaging/email/relay.ts` (imzalı istek, `RelayError.final/suppressed`); outbox modülü `email-outbox` (göç `Migration20261130151000`, ileti şifreli `PII_ENCRYPTION_KEY`, gönderilince silinir); kurallar `outbox.ts` (30 sn'den 6 saate katlanan bekleme, 10 deneme); `relay-outbox.ts` (önce yaz, bir kez dene; bastırılan alıcı yerelde `source: relay`); iş `jobs/email-outbox.ts` (dakikada bir, o anki taşıyıcıyla: Resend'e dönülünce kuyruk Resend'den gider); `deliver()` ve kampanya denemesi `provider_data.stream` gönderir (ticari → `marketing`). `messaging` göçü `Migration20261130150000` (`message_suppression.source` += `relay`). Birim testleri: `lib/messaging/email/__tests__/relay.unit.spec.ts`, `outbox.unit.spec.ts`.

- Ortam örnekleri: `apps/control-plane/env.example` (`CP_EMAIL_SES`, `SES_*`, `SES_EVENTS_TOPIC_ARNS`, `CP_EMAIL_DAILY_CAP`, değersiz), `apps/backend/env.example` (`EMAIL_TRANSPORT=relay` açıklaması).
- Gönderen kartı: `EMAIL_TRANSPORT=relay` iken `GET /admin/messaging/sender-domain` alan adını, durumu ve DNS kayıtlarını üst panelin `GET /tenant-api/v1/email/sender`'ından okur (`lib/messaging/email/relay-sender.ts`, 5 dk önbellek, hata olunca son cevap; "Doğrula" hemen yeniden okur). `senderAddress()` röle modunda From'u `<yerel kısım>@<SES alan adı>` yapar (yerel kısım: kayıtlı `sender_domain`'inki, yoksa `EMAIL_FROM`'unki, yoksa `bildirim`); alan adı doğrulanmadan (ya da duraklatılmadan) adres yok, ileti gönderilmez (röle `domain_not_allowed` demez). Panel kartı `managed` görünümünde yalnız kayıtları gösterir (ekle/kaldır yok, durum "Duraklatıldı" eklendi). Resend davranışı değişmedi. Birim testleri: `relay-sender.unit.spec.ts`, `sender-domain-card.spec.tsx`.
- Entegrasyon testleri (CI koşar, yerelde koşulmadı: yeni test veritabanı açar): üst panel `integration-tests/http/email-relay.spec.ts` (sahte SES: DNS beklerken ret, kendi alan adı ve `news.` alt alanı, yabancı/benzer alan reddi, tekrar anahtarı tek gönderim, içerik ve gövde sınırı, imza, SES hatasında anahtarın geri verilmesi, günlük sınır), `email-ses-hook.spec.ts` (openssl ile atılık sertifika, imzalı SNS: kalıcı geri dönüş yalnız o mağazada bastırır, bozuk imza/yabancı konu/eski ileti/yabancı sertifika reddi, tenant duraklatma ve sürdürme); mağaza `src/modules/email-outbox/__tests__/service.spec.ts` (röle kapalıyken şifreli bekletme ve işin tek gönderimi, tekrar anahtarı, kesin ret, 10 deneme, iki koşuda tek talep).
- KVKK: `docs/kvkk-envanter.md` §2 (`email_outbox`, Amazon SES yurt dışı aktarım satırı) ve §5 (röle tabloları).
- Güvenlik incelemesi sonrası (PR #571): röle yalnız `provisioning`/`active`/`restricted` mağazaya gönderir (`RELAY_SERVES`); askıdaki, kapanan, kapalı mağaza `unavailable_tenant` alır ve outbox iletiyi kesin ret sayıp bırakır. SES göndericisi kapanışta değil **kurulum kaldırma ve kalıcı silmede** sökülür (adım `remove_email`: ilişkiler, kimlik, tenant; "bulunamadı" tamam sayılır, yarım kalırsa kayıt tutulur, uyarı `email_sender_kept`, aynı çalışma yeniden koşunca biter); kapanışta sökülmez çünkü yeniden açılan mağaza yeni DKIM kayıtları girmek zorunda kalırdı (kapalı mağazanın imza anahtarları zaten emekliye ayrılır). SES çağrıları bağlantı 5 sn + boşta 20 sn, çağrı başına en çok 60 sn (`STALE_CLAIM_MS` 10 dk'nın çok altında). `/hooks/ses` aynı `MessageId`'yi 1 saat içinde ikinci kez uygulamaz (süreç içi, sınırlı bellek; olay yazımları zaten tekrar güvenli); başarısız sertifika indirmesi 5 dk hatırlanır, iki bellek de sınırlı; yalnız `SignatureVersion` 2. SES duraklatması kalkınca durum doğrudan `verified` olmaz, SES'e alan adının doğrulanıp doğrulanmadığı sorulur (değilse `pending_dns`). Mağaza outbox'ında çözülemeyen satır `decrypt_failed` ile başarısız sayılır, partiyi tıkamaz.
- Akış (`stream`) ve `reply_to` mağazanın seçimidir: röle mağaza arka ucunun dediğini gönderir; ticari iletinin `marketing` akışına girmesi mağaza arka ucunun (`deliver()`, kampanya) doğruluğuna dayanır. Röle tarafında ek denetim (ör. `List-Unsubscribe` taşıyan `transactional` iletiyi reddetmek) şimdilik yok; mağaza yazılımı bizim olduğundan güven sınırı imzalı mağazadır.

**Kalanlar**
1. Üst panel arayüzü (Deniz'in alanı): mağaza sayfasında "E-posta göndereni kur" + DNS kayıtları (rota hazır: `GET|POST /admin/cp/tenants/:id/email-sender`); SES duraklatma olayında personele bildirim.
2. SQS kuyruğu (röle şimdilik eşzamanlı SES çağrısı), kademeli kota (yeni mağazada ilk haftalar; **yapıldı**, "Röle sağlamlığı durumu"), M2 kredisi: üçü `relay.ts` içindeki günlük sınır noktasına bağlanır.
3. Birleşmeden önce `security-reviewer`; bulgular PR'a yazılır. KVKK yurt dışı aktarım yolu ve SES bastırma listesinin saklama süresi canlıdan önce avukat/AWS belgesiyle doğrulanır.
4. Canlıda `relay` açmanın önkoşulları: AWS canlı erişim (şirket), SNS konusu (`SignatureVersion=2` özniteliğiyle oluşturulur; kanca SHA1 imzalı iletiyi reddeder) + abonelik `/hooks/ses`, iki configuration set ve olay yayımı, mağazada `CONTROL_PLANE_URL`/`TENANT_ID`/`TENANT_SIGNING_KEY`.

### M3 durumu (2026-11-30, dal `oguzhan/e-posta-m3-editor`): kampanya editörü uygulandı, PR açıldı; kalanlar aşağıda

**Yapılanlar (backend, commit bab73f7c2, push edildi; birim testleri yeşil)**
- `mjml@5.4.1` (pnpm-lock değişti); tip bildirimi `apps/backend/src/types/mjml.d.ts`. MJML 5 eşzamansız: blok e-posta `prepareCampaign` içinde bir kez derlenir; alıcıya özel değerler yuvaya girer (`lib/email-design/slots.ts`: çıkış bağlantısı `UNSUBSCRIBE_SLOT`, `{ad}` HTML'de kaçışlı).
- Belge modeli `lib/email-design/schema.ts` (`type:"email", version:1`, bloklar: header, heading, text (adr/0070 çıplak belge), image, button, products, coupon, divider, spacer, social, footer; bağlantı yalnız https ya da mağaza yolu; `ensureFooter` alt bilgiyi her zaman sona koyar, kayıtta da uygulanır). Eski gövde (`type:"doc"`) aynı yoldan, değişmeden çizilir (`templates/campaign.ts` `classicEmail`).
- Çizim `lib/email-design/{mjml,render,resolve,brand}.ts`: her değer kaçışlı, yalnız http(s) bağlantı, `mj-raw/include/font` yok, uzak istek yok; Gmail 102 KB uyarısı (`clipped`). Ürün fiyatı gönderim anında sunucuda (`workflows/campaigns/cards.ts`, para birimi parametreli; kampanyalar bugün TRY). Kupon kodu promosyondan (`workflows/email-design/records.ts`), sosyal bağlantılar `legal.same_as`'tan.
- Marka ayarları: yeni bölüm `email_design` (renk/null=mağaza rengi, güvenli yazı tipi listesi, logo aç/kapa, alt bilgi satırı).
- Rota `POST /admin/bulk-messages/:id/render` (taslağı kaydetmeden çizer, kayıt denetimiyle aynı denetimler; kişi başı 120/10 dk; operations 403). Entegrasyon testi `integration-tests/http/campaigns-design.spec.ts` (yerelde koşulmadı).
- Hazır şablonlar için (commit 75a8ee008): `product_ids` boş, `promotion_id` null olabilir; boş blok çizilmez (birim testi `schema.unit.spec.ts`, commit 77fb17916).

**Panel (commit 1e020431f, testler 9379a1911)** `apps/panel/src/features/bulk-messages/design/`: `model.ts` (ekle/taşı/çoğalt/sil, alt bilgi sabit ve son), `templates.ts` (duyuru, yeni ürünler, indirim kuponu, bülten; yalnız veri, sözler çeviri dosyasından), `block-list.tsx` (sürükle-bırak + klavyeyle ok düğmeleri, WCAG 2.5.7), `block-settings.tsx` + `fields.tsx`, `pickers.tsx` (ürün ve kodlu promosyon seçici), `brand-settings.tsx` + `brand.ts` (katlanır "Marka ayarları", ayrı kaydedilir, Vazgeç kırmızı), `design-editor.tsx`, `starter-gallery.tsx` (dolu gövdeyi değiştireceğini uyarır), `use-live-render.ts` (700 ms bekleme, `POST /admin/bulk-messages/:id/render`, eksik blokta istek yok), `live-preview-card.tsx` (masaüstü/telefon, boyut, Gmail kesme uyarısı). Bağlantılar: `editor/email-content.tsx` ("Hazır düzenle başla"; blok gövdede yapay zekâ önerisi gizli), `editor/bulk-editor.tsx` (blok gövdede canlı önizleme kartı), `form.ts` (`Body`, eksik blok hatası `designIncomplete`), `api/*`, `report/content-summary.tsx`. Çeviri: `bulkMessages.design.*` ve `bulkMessages.errors.designIncomplete`, tr ve en. Vitest: `design/model.spec.ts`, `design-editor.spec.tsx` (ekle, klavyeyle taşı, çoğalt, sil, alt bilgi silinmez), `starter-gallery.spec.tsx`, `use-live-render.spec.tsx`, `brand-settings.spec.tsx`; bulk-messages paketinin 80 testi yeşil, panel `tsc` temiz.

**Kalanlar**
1. `security-reviewer` yapıldı (2026-11-30): KRİTİK/YÜKSEK yok; ORTA test ile doğrulandı (enjeksiyon yok), DÜŞÜK ve BİLGİ maddeleri kapatıldı; ayrıntı PR #572.
2. Sonraki PR: işlem e-postası gövdeleri aynı editörle (aynı `lib/email-design`; alt bilgi kuralı türe göre: işlem e-postasında çıkış bağlantısı yok).
3. Dil başına kampanya içeriği (kampanya modülünde dil alanı yok; şimdilik yalnız Türkçe, adr/0089 satırları).
4. ~~Yapay zekâ metin önerisinin blok editöre taşınması~~: kampanya blokları için yapıldı (M3c); işlem e-postası blokları M3c kalanı 1.
5. Plan §9 kabul ölçütü "editörü açmayan mağazanın çıktısı aynı": eski gövde `classicEmail` yolundan değişmeden çizilir (`workflows/campaigns/__tests__/render-design.unit.spec.ts`); tam HTML anlık görüntüsü yok, işlem e-postaları dilimine eklenir.


### M3b durumu (2026-11-30, dal `oguzhan/e-posta-m3b-islem-govdesi`): arka uç ve panel bitti, PR açıldı; kalanlar aşağıda

**Yapılanlar (push edildi)**
- b25cd0a4d: `lib/messaging/__tests__/classic-html.unit.spec.ts` + anlık görüntü: order.placed/shipped/delivered/invoiced tam HTML+metin, tr/en, dallar ve kendi metinler (26 görüntü). Parçalara bölmeden ÖNCE yazıldı; bölmeden sonra birebir aynı (kabul ölçütü "editörü açmayan mağazanın çıktısı aynı").
- 883a9751d (arka uç): `templates/parts.ts` (`BODY_PARTS`: message, payment, order_summary, order_link, tracking, parcel_contents, returns_info, invoice_link; `classicEmail`), dört şablon parçalardan çizilir; `lib/email-design/transactional.ts` (sistem bloğu `{kind:"system", part}`, her parça tam bir kez, ürün/kupon reddi `email_design.commercial_block`, `system_block_missing|repeated|unknown`, şablon belirteçleri dışında `messaging.template_token_unknown`, alt bilgi sonda), `transactional-render.ts` (sistem bloğu klasik düzenin HTML'iyle `mj-text` içinde; çıkış bağlantısı yok); `message_template_text.body` (jsonb, göç `Migration20261201140000`, anlık görüntü elle); servis `saveTemplateBody` (dil satırında çeviri durumuna dokunmaz); `workflows/messaging/template-body.ts` (+ `template-body-save.ts`, telafili adım); `deliver()` ve önizlemeler kayıtlı düzeni kullanır, hata/uymayan düzende klasiğe düşer; rotalar `POST /admin/messaging/customer-messages/:name/body` (`{body|null, locale?}`) ve `/render` (canlı önizleme, kişi başı 120/10 dk); denetim kaydı (blok sırası); izin testleri; birim testleri yeşil (`lib/email-design/__tests__/transactional*.unit.spec.ts`, `workflows/messaging/__tests__/template-body.unit.spec.ts`, `template-language.unit.spec.ts`); entegrasyon `integration-tests/http/customer-message-body.spec.ts` (yerelde koşulmadı).

**Kararlar**
- Dil düşüşü: Türkçe gönderim Türkçe satırın düzenini; başka dil yalnız kendi satırının düzenini kullanır, yoksa **klasik düzene** düşer (Türkçe bloklar İngilizce iletiye girmez; metinlerdeki adr/0089 kuralıyla aynı). Görev metni "Türkçe/varsayılana" diyordu; varsayılan seçildi.
- Başlık ve giriş metni "message" sistem bloğudur; sözler mevcut metin alanlarından (Müşteri mesajları penceresi) gelir. Sistem bloklarının yazı tipi klasik (Arial) kalır; marka yazı tipi yalnız mağazanın kendi bloklarına uygulanır.

**Panel (commit'ler f7074b921 + bc7b5b45e)**
- `bulk-messages/design/model.ts` (`system` türü, `isLocked`, `AddableKind`), `block-list.tsx` (sistem bloğu taşınır, kopyalanmaz/silinmez, kilit simgesi), `block-settings.tsx` (`tokens`, `shopDetails`, sistem notu), `design-editor.tsx` (`addable`, `tokens`, `shopDetails`, `brand`), `use-live-render.ts` (`useRestingContent`, `liveState`, `designReady`; kampanya davranışı aynı), `content/editor/{rich-editor,toolbar,token-menu}.tsx` (`shopDetails`), `settings/api/customer-messages.ts` (`body`, `useSaveMessageBody`, `bodyRenderQuery`), `settings/message-layout.ts` (başlangıç düzeni arka uçla aynı kimliklerle; ürün/kupon eklenemez), `settings/components/message-layout-dialog.tsx`.
- Bağlantı: Müşteri mesajları penceresinde, düzeni olan e-postada "E-posta düzeni" düğmesi (metinde kaydedilmemiş değişiklik varken kapalı, "önce kaydedin" notu); düğme mesaj penceresini kapatıp düzen penceresini aynı dilde açar (`customer-messages-card.tsx`). Düzen penceresi: klasik düzen önizlemesi + "Bloklarla düzenlemeye başla", blok editörü + canlı önizleme (`/render`), "Varsayılana dön" (kaydedince `body: null`), Vazgeç FormDialog'un kırmızı `cancel` düğmesi; yetkisiz rol yalnız görür.
- Çeviri: `bulkMessages.design.kinds.system`, `bulkMessages.design.system.*`, `systemFixed`, `notes.system`, `settings.notifications.customer.layout.*` (tr, en).
- Vitest: `settings/message-layout.spec.ts`, `settings/components/message-layout-dialog.spec.tsx` (karttan açılır; başla → sistem blokları, menüde ürün/kupon yok, canlı önizleme isteği; Varsayılana dön → `{ body: null }`; salt okur), `design/model.spec.ts`'e sistem bloğu; bulk-messages/design, müşteri mesajları kartı ve `house-rules.spec.ts` ile 11 dosya 52 test yeşil; panel `tsc --noEmit` temiz, değişen dosyalarda eslint temiz.
- `workflows/messaging/deliver.ts` 344 satırdan 274'e: yardımcılar (`creditsSpent`, `channelReady`, `noteSkip`, `clearSkip`, `shownInHistory`, `NotificationRows`) `deliver-parts.ts`'e taşındı, davranış aynı (`classic-html` anlık görüntüleri, `template-body`, `render-locale`, kampanya kredisi ve otomasyon gönderim testleri yeşil).

**Kalanlar**
1. ~~Kalan işlem şablonları aynı `body` alanıyla parçalara bölünür~~: yapıldı (M3c); otomasyonlar (ticari, ayrı kural) ayrı iş.
2. ~~Alt bilgi bloğunun panel notu türe göre ayrılmalı~~: yapıldı (`notes.footerTransactional`, `DesignEditor transactional`).
3. ~~Birleşmeden önce `security-reviewer`~~: çalıştırıldı; KRİTİK/YÜKSEK/ORTA yok. Düşük bulgular kapatıldı: D1 düzenleyicide kalıcı İYS uyarısı + kayıtta ticari söz uyarısı (`commercial_words`, ret değil; `lib/email-design/transactional-checks.ts`); D2 kayıtta örnek veriyle çizim, Gmail kırpıyorsa ya da sistem blokları ilk 90 KB'ta değilse `email_design.too_large`; D3 denetim kaydına bağlantılar (`href`/`src`/metin bağlantıları) ve gövdenin sha256 özeti; B1 MJML hata logu yalnız `tagName` + `line`.

### M3c durumu (2026-11-30, dal `oguzhan/e-posta-m3c-sablonlar`): kalan işlem şablonları ve blok yapay zekâ önerisi; PR açıldı, kalanlar aşağıda

**Yapılanlar**
- 57419da7c + b780c7754: `lib/messaging/__tests__/classic-html-rest.unit.spec.ts` (97 tam HTML+metin anlık görüntüsü, tr/en, dallar ve kendi metinler): iade (5), ödeme bağlantısı, rezervasyon (4), hediye kartı, sipariş bağlantısı, sipariş notu, ödeme hatası, hesap (3), stok (2). Görüntüler bölmeden önce üretildi (dosya ilk commit'e girmemişti, `__snapshots__` ikinci commit'te; içeriği bölmeden önceki koşunun çıktısıdır), bölmeden sonra birebir aynı.
- Bu 19 şablon parçalara bölündü: `templates/edited-body.ts` (`editedBody`: mesaj parçası + şablonun parçaları + alt bilgi; `withBody`: `body` ve klasik `email`). Yeni parçalar (`BODY_PARTS`): `return_lines`, `return_code`, `refund`, `refused_lines`, `return_again`, `pay_items`, `pay_link`, `departures`, `cancel_terms`, `voucher`, `gift_message`, `gift_cards`, `gift_how_to`, `staff_note`, `cart_link`, `reset_link`, `verify_code`, `account_invite`, `confirm_link`, `product_link`; mevcut `order_link` sipariş bağlantısı, sipariş notu ve rezervasyon iptalinde yeniden kullanıldı. Panel adları `bulkMessages.design.system.*` (tr, en); sistem bloğu notları sipariş dışı mesajlara göre genelleştirildi ("Mesaj bölümü").
- `bodyTemplate` (düzenlenebilir + işlem türü + parçalı, güvenlik incelemesinden sonra kilitli liste dışında); "E-posta düzeni" bu mesajlarda da açılır. Birim: `template-body.unit.spec.ts` (19 şablon parçalı, her parça bilinen ve tek; ödeme bağlantısı, şifre yenileme, iade kodu, hediye kartı kodu, kalkış başlangıç düzeninde çizilir).
- Yapay zekâ (docs/27 M3 kalanı 4, yalnız kampanya): blok editörde başlık ve metin bloğunun ayar başlığında "Yapay zekâ ile yaz" (`design/block-ai.tsx`). Mevcut `campaign_email` görevi aynen kullanılır (kredi, rol, `MARKETING_CAMPAIGNS` bayrağı, kabul kaydı mevcut yoldan; arka uçta yeni rota yok). Başlık bloğu konu satırı adaylarından birini alır (seçilen sıra kabulde kaydedilir), metin bloğu paragrafları; dolu blokta bir kez daha sorulur; Vazgeç kırmızı (`variant="cancel"`). `CampaignAi`'ye isteğe bağlı `copy` (başlık/açıklama/düğme). Arka uç: blok gövdeli kampanyanın verisi artık başlık ve metin bloklarından ve ürün bloklarından okunur (`lib/ai/facts/campaign.ts` `designBodyFacts`; önce blok gövdede `body` boş gidiyordu). Vitest `design/block-ai.spec.tsx`.

**Kararlar**
- `consent.confirm` blok editöre açılmadı: çift onayın sözleri İYS kanıtıdır, düzeni platformundur (testte "düzenlenemez" örneği artık bu; önceki örnek `account.password_reset` artık parçalı).
- ~~Şifre yenileme ve doğrulama e-postaları açıldı~~: güvenlik incelemesinden sonra kapatıldı (aşağıda).

**Güvenlik incelemesi (2026-11-30, `security-reviewer`; KRİTİK/YÜKSEK yok)**
- ORTA (oltalama): tek kullanımlık bağlantı ya da kod taşıyan ve herkesin herhangi bir adrese tetikleyebildiği e-postalar blok düzenleyiciye kapalı: `account.password_reset`, `account.verify_email`, `order.access_link`, `payment_link.sent`, `stock.alert_confirm`. Liste `packages/types/src/email-layout.ts` (`LOCKED_BODY_TEMPLATES`, panel okur) ve arka uç aynası `lib/messaging/locked-bodies.ts` (birim test eşitliği tutar). `bodyTemplate` bunlarda null: görünümde `body: null`, `/body` ve `/render` 404, kayıtlı gövde gönderimde yok sayılır ve klasik e-posta gider; sözleri yine düzenlenir; parçaları ve 97 anlık görüntü aynı. Panel bu mesajlarda "E-posta düzeni" yerine kilitli not gösterir (`settings.notifications.customer.layout.locked`). #583'ün dört sipariş e-postası açık kaldı: sipariş bağlantısındaki belirteç tek kullanımlık değil, süreli ve yeniden kullanılabilir bir erişim anahtarı (`lib/orders/access-token.ts`, HMAC(id, e-posta, bitiş)); bu e-postalar rastgele bir adrese istekle tetiklenemez.
- DÜŞÜK: açık işlem e-postasında gövde kaydı dış alan adına giden bağlantı (düğme, bağlantılı görsel, metin bağlantısı; göreli yol ve mağazanın kendi alan adı hariç, `www.` eşit sayılır) içeriyorsa `warnings: ["external_link"]` (ret değil; `externalLinkWarnings`), panel uyarı bildirimi (`layout.externalLink`, tr/en).
- DÜŞÜK (yapay zekâ): blok metninin veri bloğunda kaldığı, sistem iletisinin `DATA_RULE` ile başlayıp `DATA_LAST` ile bittiği ve blok sözlerini içermediği testle sabitlendi (`campaign-facts.unit.spec.ts`); panelde metin bloğu önerisinin paragraflarından adres kalıpları (şemalı adres, `www.`, yol taşıyan alan adı, `mailto:`) önizlemeden ve kabulden önce ayıklanır (`design/ai-words.ts`).
- BİLGİ: `{ödeme_bağlantısı}` yalnız `payment_link.sent`'te var ve o kilitli; hiçbir düzenlenebilir gövde onu sunmaz (test).

**Kalanlar**
1. ~~İşlem e-postası blokları için yapay zekâ önerisi~~: yapıldı (aşağıda "M3c kalanı 1 durumu"). `campaign_email` bir kampanya kaydına bağlı (varlık `campaign`, bayrak `MARKETING_CAMPAIGNS`) olduğundan işlem düzeni penceresinde düğme yok. Gerekeni: yeni görev (ör. `message_block`; varlık mesaj şablonu adı, rol müşteri mesajı düzenleyebilenler, bayraksız, istem metninde "ticari dil, indirim, kampanya, ürün övgüsü yok; yalnız bilgilendirme" kısıtı ve kapı denetimi), üst panel `ai-gateway/limits.ts` ve `packages/types` kredi tablosuna görev satırı. Yapay zekâ ve kredi yoluna dokunduğu için ayrı PR + `security-reviewer`.
2. Otomasyon şablonları (ticari) ayrı kural; bu dilime girmedi.
3. Personel bildirimleri (`staff.*`) düzenlenebilir değil; blok editör kapsamı dışında.

### M3c kalanı 1 durumu (2026-11-30, dal `oguzhan/e-posta-islem-ai`): işlem e-postası bloklarında yapay zekâ; PR açıldı

**Yapılanlar**
- Yeni görev `transactional_email_text` (`lib/ai/registry/message-tasks.ts`): metin, eşzamanlı, JSON + düzyazı (mağazanın yazım yönergesi ve görev talimatı uygulanır), seçeneksiz, bayraksız, rol sahip + yönetici (destek oturumunun rolü yok, `authorize-task` reddeder). Yanıt `{"headings": [3], "paragraphs": [1-3]}`.
- Varlık `message_template`, kimlik `msgt_<dil>_<blok>_<şablon>` (ör. `msgt_tr_b1a2c3d4_order.shipped`; doğrulayıcı deseni ayrı). Veri (`lib/ai/facts/message.ts`): mesajın konu satırı (mağazanınki, yoksa platformun o dildeki metni; belirteçler doldurulmadan), o bloğun **kayıtlı** metni, mağaza adı, dil. Sipariş, müşteri, önizlemenin örnek değerleri gönderilmez; kilitli güvenlik şablonları ve blok düzeni olmayan mesajlar `ai.unknown_entity`. Paneldeki kaydedilmemiş sözler gitmez (kampanyadaki gibi "kayıtlı hâlinden yazılır" notu).
- İstem (`lib/ai/crafts/message.ts`): değişmez kurallarda (sahibin görev talimatı bunları değiştiremez) reklam/kampanya/indirim/kupon/ürün tanıtımı/alışverişe çağrı yasağı (İYS) ve bağlantı/adres/telefon yasağı; yalnız verideki rakamlar; kişi adı ve `{yer tutucu}` yok; dil verideki `language` alanından.
- Kapı (`lib/ai/message-text.ts`): kampanya e-postasının kapısı (biçim, bağlantı, kişisel veri, belirteç, verilmeyen rakam) + ticari söz (`readsCommercial`, kayıttaki uyarıyla aynı liste) reddi. Kabulde seçilen başlığın sırası kaydedilir (`draft-candidates.ts` `LISTED`).
- Kredi 2 (`campaign_email` ile aynı sınıf), üst panel tavanı `text(4_800)` (= `maxTokensOf`, `shop-parity` yeşil); kullanım kaydı ve hız sınırı (`ai_text`) mevcut `/admin/ai/suggestions` yolundan; yeni rota yok.
- Panel: `design/block-ai-target.ts` (`campaignBlockAi`, `messageBlockAi`, `readBlockWords`), `BlockAi` göreve ve bloğa göre varlık alır; `CampaignAi` artık `entity` alır, seçeneksiz görevde amaç seçimi gizli. E-posta düzeni penceresi (yazma yetkisiyle, Türkçe ve İngilizce düzen) başlık/metin bloğunda "Yapay zekâ ile yaz"; metin paragraflarındaki adresler önizleme ve kabul öncesi ayıklanır (`ai-words.ts`). Çeviri: `bulkMessages.ai.block.message.*`, `ai.tasks.transactional_email_text`; yönerge görev listesine eklendi.
- Testler: `lib/ai/__tests__/message-text.unit.spec.ts` (13: kimlik, veri bloğu ve örnek veri yokluğu, kilitli şablon, kurallar katmanı, rol/bayrak, kapı, sahte servis, kabul sırası), `registry-select`/`instruction-layers` listeleri, `credit-table`, üst panel `shop-parity`; panel `block-ai.spec.tsx` (+3), `message-layout-dialog.spec.tsx` (+1), house-rules. Entegrasyon `integration-tests/http/ai-message-block.spec.ts` yazıldı, yerelde koşulmadı.

**Kararlar**
- Görev metni "o blokta yazılı metin" diyordu; metin istemciden alınmaz, sunucuda kayıtlı düzenden blok kimliğiyle okunur (adr/0071 §10: kaydın metni istemciden gelmez).
- Bir çağrı hem başlıkları hem paragrafları döner (kampanya gibi); başlık bloğu birini, metin bloğu paragrafları alır.

**Kalanlar**
1. Birleşmeden önce `security-reviewer` (yapay zekâ ve kredi yolu); bulgular PR'a.

### M2 durumu (2026-11-30, dal `oguzhan/e-posta-m2-kontor`): uygulandı, PR açıldı; kalanlar aşağıda

**Kararlar**
- AI defteri `kind` ile genelleştirilmedi (cüzdan/sipariş tekil indeksleri, operasyon ve günlük sınır SQL'i her sorguda değişirdi): **paralel defter aynı modülde** (`ai-credits`): `email_credit_wallet` (aylık hak + satın alınan, satın alınan süresiz), `email_credit_entry` (yalnız ekleme: aylık hak, paket, süre dolumu; `grant_ref` tekil), `email_credit_charge` (ileti başına bir satır, `(tenant_id, message_key)` tekil: aynı anahtar bir kez düşer; SES hatasında `released`, yeniden denemede yeniden `charged`). Aynı modülde olduğu için ödenen paket aynı işlemde krediye döner.
- Satın alma yolu AI'ınki: `ai_credit_order.product` (`ai` | `email_marketing`), bekleyen talep ürün başına bir; personel aynı "ödendi" rotasıyla onaylar (denetim kaydına `product` eklendi). Paketler `ai_credit_setting.email_packs` (null: `EMAIL_PACK_DEFAULT` 10.000 = 99 TL); sahip `POST /admin/cp/ai/settings` `email_packs` ile değiştirir (üst panel arayüzü yok, Deniz'in alanı).
- Plan anahtarı `email_marketing_monthly` (grant türü; seed: Başlangıç 5.000, Profesyonel 20.000).
- Röle: günlük sınırdan sonra `marketing` akışı 1 kredi düşer; yoksa kalıcı `credits_exhausted` (402, `EMAIL_RELAY_FINAL_REFUSALS`'ta); SES hatasında kredi geri verilir; `transactional` hiç düşmez. Adil kullanım 10.000/ay yalnız uyarı (`transactional_this_month`).
- Röle kapalıysa (Resend/SMTP) krediler yalnız bilgi; uygulama rölededir.

**Yapılanlar**
- Commit 1 (üst panel + types, push edildi): göçler `ai-credits/Migration20261130200000`, `plans/Migration20261130200100`; `modules/ai-credits/service-email.ts`, `lib/email-credits/credits.ts`, rotalar `GET /tenant-api/v1/email/credits`, `POST /tenant-api/v1/email/orders` (tablo + gövde sınırı + e-posta hız profili); birim `lib/email-relay/__tests__/relay-credits.unit.spec.ts`; entegrasyon `integration-tests/http/email-credits.spec.ts` (yerelde koşulmadı); `mailShop` artık `email_marketing_monthly` (varsayılan 1000) paketi atar.
- Commit 2 (mağaza): `lib/control-plane/email-credits.ts` (60 sn önbellek, `registerProcessCache`), `lib/campaigns/email-credits.ts` (saf kurallar), `workflows/campaigns/credits.ts`, `audience-preview` cevabına `credits` (`enforced`, `remaining`, `short`), `deliver()` sonucu `no_credits`, kampanya duraklama nedeni `credits` (göç `campaigns/Migration20261130210000`, tur kredi kadar gönderir, kredi gelince uyanır), `GET /admin/messaging/email-credits`, `POST /admin/messaging/email-credits/orders` (izin: okuma sahip+yönetici, talep yalnız sahip; destek erişimine kapalı; hız `ai_credit_order`), hata anahtarları `email_credits.*`, iş `jobs/email-credits.ts` (15 dk; %80, %100, adil kullanım zili, ayda bir), zil metinleri ve `OPEN_ALERTS`.
- Commit 3 (mağaza testleri): `lib/campaigns/__tests__/email-credits.unit.spec.ts` (creditFit, sendableNow, creditLevel, pastFairUse), `jobs/__tests__/email-credits.unit.spec.ts` (`checkEmailCredits`: %80, bitti, adil kullanım, ay anahtarlı tekrarsızlık), `workflows/campaigns/__tests__/credits.unit.spec.ts` (röle/SMTP/Resend ayrımı; tur kredi kadar gönderir, kredi yoksa hiç göndermeden `credits` ile durur, röle arada reddederse durur ve o alıcı yeniden gönderilmez; SMS'e dokunmaz; `creditsBack`: paket ödenince ya da yeni ayda, röle bırakılınca, kredi okunamayınca uyanır); `relay.unit.spec.ts`'e `credits_exhausted` kesin ret. Testler tam %80'de uyarının kayan nokta yüzünden çıkmadığını yakaladı; düzeltildi. Uyanma koşulu `creditsBack` olarak çıkarıldı ve taze okur.
- Commit 4 (üst panel): `.snapshot-ai-credits.json` göçe göre elle güncellendi (`db:generate` veritabanı ister): üç `email_credit_*` tablosu, `ai_credit_order.product` ve `(tenant_id, product)` bekleyen tekil indeksi, `ai_credit_setting.email_packs`. CHECK ve tetikleyiciler AI tablolarında olduğu gibi anlık görüntüde yok.
- Commit 5 (panel): `features/email-credits/` (API şeması, `EmailCreditsCard`, `EmailPackDialog`, `CreditsShort`); kart kampanyalar ekranında (liste üstü) ve Ayarlar > Yapay zekâ'da AI kredi kartının altında; yalnız sahip+yönetici okur, "Ek paket al" yalnız sahibin; röle göndermiyorsa (`enforced` false) ya da üst panel cevap vermezse kart hiç çizilmez. Gönderim kartında kitle kalan haktan fazlaysa uyarı (gönderim kapanmaz, hak bitince duraklar). Duraklama nedeni `credits` etiketi, `usage-card` `Mail` simgesi, plan fikstürü, tr/en anahtarları (`emailCredits.*`). Vitest: `email-credits-card.spec.tsx`, `send-card.spec.tsx`'e uyarı.

**Kalanlar**
1. Üst panel arayüzü (Deniz'in alanı): talepler listesinde `product` sütunu (e-posta paketi talebi AI talebinden ayırt edilsin), e-posta paketleri ayar ekranı (rota hazır: `POST /admin/cp/ai/settings` `email_packs`).
2. Sonra: e-posta cüzdanı uzlaştırma işi (defter + harcama = bakiye), `email_credit_charge` budaması; röle arada `credits_exhausted` derse o tek alıcı `failed` kalır (outbox anahtarı kesin ret), kredi gelince yeniden denenmez.
3. Birleşmeden önce `security-reviewer` (kredi, ödeme talebi, göç); bulgular PR'a. Yapıldı (2026-11-30): KRİTİK/YÜKSEK yok; DÜŞÜK (SES aldıktan sonra kayıt düşerse iade/bırakma yok, maskeli olay `cp.email_relay_sent_unrecorded`) ve BİLGİ maddeleri kapatıldı: bilinen pazarlama şablonu (`EMAIL_MARKETING_TEMPLATES`) `transactional` akışta `invalid`; adil kullanımı aşan mağazalar günde bir `cp.email_fair_use_passed` uyarısıyla operatörlere (üst panelde personel kutusu yok, log uyarısı); `GET /tenant-api/v1/email/credits` kilitsiz ve yazmasız okur; kredi okunamazsa kampanya duraklı kalır.

**Göç geri alma notu:** `plans/Migration20261130200100` down, `email_marketing_monthly` anahtarlı tüm `package_limit` satırlarını **ve mağazaya özel `tenant_override` istisnalarını siler** (eski CHECK bunları kabul etmez). Geri alınıp yeniden uygulanırsa paket değerleri seed'den gelir, mağaza istisnaları elle yeniden girilmelidir; geri almadan önce `tenant_override` satırları dışa alınır.

### M2 mutabakat + M3 dil başına kampanya durumu (2026-11-30, dal `oguzhan/e-posta-dil-mutabakat`): bitti, PR açık

**M2 mutabakat (commit 445ff13fc, üst panel, bitti)**
- Röle: SES reddedip kredi iadesi de başarısız olursa claim silinmez, `email_relay_message.failed_at` ile işaretlenir (göç `email-sending/Migration20261201150000`); işaretlenemezse eskisi gibi silinir. Mağazanın yeniden denemesi işaretli claim'i bırakıp anahtarı yeniden alır (`claimMessage`), günlük sınır ve ay sayıları işaretlileri saymaz.
- `modules/ai-credits/service-email-checks.ts` (`EmailCreditChecks`, zincirde `EmailCredits` ile `AiCreditOrders` arası): `emailChargeFindings` (düşülmüş ama claim'i failed/eksik/askıda), `refundFailedEmail` (cüzdan kilidi altında, claim hâlâ failed ise koşullu iade; kesin SES hatası tek iade durumu), `emailUnbilled` (SES'in aldığı pazarlama iletisi, anahtarına düşüm yok; cüzdan açılmadan önceki iletiler hariç), `emailWalletMismatches` (satın alınan: defter - düşülen = bakiye; aylık hak: allowance - bu ayın düşümü = bakiye; yalnız rapor).
- `lib/email-credits/reconcile.ts` + `jobs/email-credit-reconcile.ts` (her gün 00:40 UTC, kilitli): failed → iade; eksik/askıda (1 saatten eski) → yalnız sayı logu `cp.email_credit_unsettled`; faturasız → `chargeMarketing` ile düşüm (kalmadıysa `unpaid` sayılır); mağaza başına bir `email_credit.reconcile` denetim kaydı (charge/mesaj kimlikleri ≤50, sayılar); özet logu `cp.email_credit_reconciled` (adres ve anahtar yok). Pencere 30 gün (röle satırları 35 günde budanır).
- Testler: `lib/email-credits/__tests__/reconcile.unit.spec.ts`, `relay-credits.unit.spec.ts` (failed işaretleme) yeşil; entegrasyon `integration-tests/http/email-credits-reconcile.spec.ts` yazıldı, yerelde koşulmadı. control-plane `tsc` temiz.

**M3 kalan 3, dil başına kampanya (commit 92a3d1150, arka uç bitti)**
- Karar: adr/0089'un kardeş satırı yerine `bulk_message.translations` (jsonb, `{ en: { subject, preheader, body } }`): kampanya bir gönderim kaydıdır (durum, sayılar, tekil utm); kardeş satır her listelemeyi ve tekilliği bozardı. Yapay zekâ taslağı kaydedilmez, kişi kaydedince yayına girer (K14).
- `bulk_message.untranslated` (`skip` | `source`): yeni kampanyada `skip`; göç eski kampanyaları `source` yapar (bugünkü davranış). `bulk_message_recipient.locale`: liste dondurulurken müşteri `metadata.qt_locale`'den (abonelik izni: tr). Çevirisi olmayan + `skip` → alıcı `skipped`, neden `untranslated` (yeni `SKIP_REASONS` öğesi). Göç `campaigns/Migration20261201160000`, anlık görüntü elle güncellendi.
- Gönderim: `workflows/campaigns/languages.ts` (`preparedPerLocale`, `sendLocaleOf`); içerik alıcının dilinde (yoksa politikaya göre Türkçe), alt bilgi ve çıkış bağlantısı alıcının dilinde (`unsubscribePageUrl(..., locale)`, `LOCALIZED_LINK_PATHS.unsubscribe.en`). SMS herkese Türkçe (değişmedi).
- Rotalar: `GET /:id/preview?locale=`, `POST /:id/render` gövdede `locale`, yeni `POST /admin/bulk-messages/:id/translate` (TRANSLATION_TASK yetki/kota/kullanım kaydı, `lib/campaigns/translate-texts.ts` ile segmentler; hız 20/10 dk; izin testi false). Rapor `locales` (dil kırılımı, `lib/campaigns/language-report.ts`).
- Testler: `lib/campaigns/__tests__/languages.unit.spec.ts`, `translate-texts.unit.spec.ts`, `unsubscribe.unit.spec.ts` (İngilizce yol), izin testi; kampanya/mesajlaşma/hata/http birimleri yeşil (yerelde `.env.test` gerekir). Entegrasyon `integration-tests/http/campaigns-languages.spec.ts` yazıldı, koşulmadı. backend `tsc` temiz.

**Panel (bitti)**: `form.ts` (`translations.en` ve `untranslated` alanları, İngilizce Türkçeyle aynı denetimden geçer; boş İngilizce `translations: null`; `contentIn` bir dilin içeriği), `editor/email-language.tsx` (vitrin dili açıksa "Türkçe | English" anahtarı, İngilizce sekmede "Yapay zekâyla çevir": yazılan Türkçe `POST /:id/translate`'e gider, cevap alanlara kaydedilmemiş değişiklik olarak dolar, kişi kaydeder; "Kendi dilinde metin olmayan alıcıya": "Gönderme" varsayılan / "Türkçesini gönder"), `editor/email-content.tsx` (alanlar ve gövde seçili dile bağlanır, dil değişince editör yeniden kurulur; "Yapay zekâ ile öner" yalnız Türkçede), canlı ve kayıtlı önizleme seçili dilde (`useLiveRender(..., locale)`, `renderedPreviewQuery(..., locale)`), kaydetme hatası yalnız İngilizcedeyse İngilizce sekme açılır; rapor `report/language-card.tsx` (Türkçe dışında dil varsa dillere göre hedef/gönderilen/sırada/başarısız/atlanan); tr/en metinler (`bulkMessages.language.*`, `bulkMessages.skip.untranslated`, `bulkMessages.report.languages*`). adr/0089'a kardeş satırdan sapmanın gerekçesi ek olarak yazıldı.
- Testler (yerel, yeşil): `form.spec.ts`, `editor/email-language.spec.tsx` (yeni: dil kapalıyken anahtar yok; yapay zekâ taslağı alanlara dolar, kaydetmeden yazılmaz, kayıtta `translations` ve `untranslated` gider; reddedilince alanlar boş kalır), `report/report-view.spec.tsx` (dil kartı), `bulk-editor.spec.tsx`; `bulk-messages` altındaki 17 dosya + `src/theme/house-rules.spec.ts` (96 test). Panel `tsc` ve `eslint` temiz.

**Güvenlik incelemesi sonrası (PR #585; KRİTİK/YÜKSEK yok)**
- Röle SES hatasını sınıflandırır (`lib/email-relay/ses-errors.ts`, `sesRefusedForCertain`): yalnız tek denemede gelen 4xx (`MessageRejected`, `MailFromDomainNotVerifiedException`, `AccountSuspendedException`, `SendingPausedException`, `BadRequestException`, `NotFoundException`, `LimitExceededException`, `TooManyRequestsException`) kesin rettir → iade + bırakma (iade olmazsa `fail()`). Zaman aşımı, 5xx, soket kopması, mesaj kimliksiz cevap ve SDK'nın iki kez denediği çağrı belirsizdir: iade yok, `fail()` yok, claim `in_flight` kalır, log `cp.email_relay_send_uncertain`, mağazaya 503 `unavailable` (yeniden denenir). Aynı anahtarla yeniden deneme `in_flight` (409) alır; ikinci gönderim ve ikinci düşüm yok. `STALE_CLAIM_MS` (10 dk) geçince anahtar yeniden alınabilir (çökme sonrası ile aynı çizgi): düşüm anahtar başına bir olduğu için yeniden ücret alınmaz, ama ilk ileti gerçekten gittiyse ikinci e-posta mümkündür (bilinen kalan risk; **kapandı**, aşağıda "Röle sağlamlığı durumu": talep `uncertain_at` ile işaretlenir, mağaza kalıcı `uncertain` alır). Sahte SES `failNext(call, ad, httpStatus)`.
- Mutabakat sorguları ayrıldı: `emailFailedCharges` (claim tarafından `failed_at IS NOT NULL` kısmi indeksiyle, sayfalı, iade edilir) ve `emailUnsettledCounts` (eksik/askıda, mağaza başına yalnız sayı); `emailChargeFindings` kaldırıldı.
- Çeviri yalnız taslak kampanyada: değilse `ConflictError("campaigns.locked")` (`lib/campaigns/translatable.ts`).
- Testler: `ses-errors.unit.spec.ts`, `relay-credits.unit.spec.ts` (zaman aşımı/5xx/kimliksiz: kredi ve claim kalır, yeniden deneme `in_flight`), `reconcile.unit.spec.ts`, backend `translatable.unit.spec.ts`; entegrasyon `email-credits.spec.ts`'e belirsiz durum eklendi (CI'da).

**Kalanlar** (dördü de yapıldı: aşağıdaki "dil başına kampanya kalanları" bölümü)
1. ~~Deneme gönderimi İngilizce sekmede İngilizce~~
2. ~~Ürün kartlarının İngilizce adı ve yolu~~
3. ~~SMS dil başına~~
4. ~~"Türkçeden kopyala" düğmesi~~

### M3 dil başına kampanya kalanları (2026-11-30, dal `oguzhan/e-posta-dil-ekleri`): bitti, PR açık

**Arka uç (commit de54fd58f)**
- Deneme gönderimi seçilen dilde: `POST /admin/bulk-messages/:id/test-send` gövdesi `{ locale?: "tr" | "en" }` (`AdminTestSendCampaign`, yoksa Türkçe). İçerik o dilin çevirisinden, hazırlık ve çizim `withMessageLocale` içinde: konu öneki (`[Test]`), alt bilgi ve çıkış bağlantısı (`unsubscribePageUrl(..., locale)`) o dilde. Kampanya o dilde tam değilse `400 campaigns.content_missing` (`field: translations.en`); Türkçeye düşülmez (deneme ne gideceğini göstermeli).
- Ürün kartları alıcının dilinde (`workflows/campaigns/cards.ts`): mesajın dili (`currentMessageLocale`, gönderimde alıcınınki) Türkçe değilse ürün Store API kuralıyla o dilde tamsa (`rowsInLocale`, Merchant beslemesinin aynı denetimi: Medusa Translation başlık/açıklama, varyant adları, onaylı ve tam `product_extension` satırı) **ve** url-registry'de o dilde etkin yolu varsa İngilizce ad + `/en/...` yolu; değilse Türkçe ad + Türkçe yol (ikisi birlikte; İngilizce adın yanına Türkçe yol ya da tersi konmaz). Kategori bağlantıları aynı kural (`categoryNamesIn` + İngilizce yol). `untranslated: source` ile Türkçe metin alan İngilizce alıcıda da kartlar İngilizcedir (alıcının dili; alt bilgi gibi).
- **Fiyat kuralı:** kart fiyatı alıcının pazarına göre değil, kampanyanın para biriminde (bugün herkes için TRY, `productCards(..., currency = "try")`, biçim `tr-TR`). İngilizce alıcı da ₺ görür; vitrindeki `/en` pazar fiyatıyla (D1) aynı olmayabilir. Pazar başına fiyat ayrı karar ister (kampanyanın para birimi alanı ya da alıcı pazarı); yapılmadı.
- SMS dil başına: aynı `bulk_message.translations` JSON'unda `en.sms` alanı (doğrulayıcıda isteğe bağlı, eski kayıtlar bozulmaz). `translationReady(t, channel)`: SMS için metin dolu olmalı; `contentLocaleFor` ve `sendLocaleOf` artık SMS'e de alıcının dilini uygular, aynı `untranslated` politikası (yeni kampanyada `skip`: İngilizce SMS'i olmayan kampanya İngilizce alıcıyı atlar, neden `untranslated`). Önizleme `?locale=en` SMS'te de çalışır; parça sayısı o dilin sonuyla sayılır.
- İYS/ret satırı alıcının dilinde: yeni pazarlama ayarı `marketing.sms_opt_out_translations: { en: string | null }` (80 karakter, temiz metin). `optOutLineIn` (`workflows/campaigns/prepare.ts`): dilin kendi satırı, boşsa Türkçe satır (SMS hiçbir zaman ret satırsız gitmez, 6563). Kayıt denetimi İngilizce SMS'i kendi satırıyla en uzun haliyle sayar, aşarsa `campaigns.sms_too_long` alanı `translations.en.sms`.
- Selamlama: `{ad}` adı olmayan alıcıda hazırlandığı dilin selamlamasıyla dolar (`PreparedCampaign.greeting`; İngilizcede "Dear customer"); önceden İngilizce e-postada da Türkçe selamlama çıkıyordu.
- Testler (yerel, yeşil): `workflows/campaigns/__tests__/cards-locale.unit.spec.ts`, `sms-locale.unit.spec.ts`, `lib/campaigns/__tests__/languages.unit.spec.ts` (SMS kuralı), mevcut kampanya birimleri; `way-out.unit.spec.ts` yerelde `.env.test` olmadan koşmaz (önceden de öyle). Entegrasyon `integration-tests/http/campaigns-languages-sms.spec.ts` (İngilizce deneme, eksik dilde ret, SMS İngilizce ret satırı ve Türkçeye düşüş, uzunluk) yazıldı, yerelde koşulmadı. backend `tsc` temiz (yerelde `.medusa` tipleri olmadan yalnız ilgisiz TS7006'lar).

**Panel (commit 2174208b1)**
- Deneme: `TestSendCard` içerik sekmesinde açık dili gönderir (`useTestSend` `{ locale: "en" }`), İngilizcede "Deneme, açık dil sekmesindeki İngilizce metinle gider." notu; düğme o dilin içeriği eksikse kapalı. Gerçek gönderimin engeli dilden bağımsız (Türkçe tam olmalı).
- SMS: `SmsContent` vitrin dili açıksa aynı "Türkçe | English" anahtarı ve "Kendi dilinde metin olmayan alıcıya" seçeneği (`EmailLanguage` `channel="sms"`; yapay zekâ çevirisi SMS'te yok, İngilizce elle yazılır). Alan `translations.en.sms`, sayaç ve "Her SMS'in sonuna" satırı o dilin ret satırıyla (`useSmsRules` `measure(text, locale)`, `footerIn`); İngilizce satır yoksa uyarı notu. Kayıtlı önizleme ve parça sayısı seçili dilde.
- Ayarlar > SMS ret metni kartında vitrin İngilizcesi açıksa "İngilizce ret metni" alanı (`sms_opt_out_translations.en`).
- "Türkçeden kopyala": İngilizce sekmede gövde boş ve Türkçe gövde doluyken görünür; Türkçe gövdeyi (blok tasarım ya da eski belge) kopyalar, editör yeniden kurulur; kaydedilmemiş değişikliktir, kişi kaydeder.
- Çeviri: `bulkMessages.language.copy/copyHint/smsEnglishHint`, `bulkMessages.sms.optOutEnglishMissing`, `bulkMessages.test.inEnglish`, `settings.sms.optOut.labelEn/placeholderEn/hintEn` (tr, en).
- Testler (yerel, yeşil): yeni `editor/language-extras.spec.tsx` (kopyala, İngilizce deneme, eksik dilde düğme kapalı, İngilizce SMS ve ret satırı), `form.spec.ts` (İngilizce SMS sayımı ve gövdesi), `bulk-message-settings-card.spec.tsx` (İngilizce ret metni); `bulk-messages` 21 dosya + `house-rules` + ayar kartı: 117 test. Panel `tsc` ve değişen dosyalarda `eslint` temiz.

**Kalanlar**
1. Kart fiyatı alıcının pazar para biriminde değil (yukarıdaki fiyat kuralı); gerekirse ayrı karar.
2. SMS için "Yapay zekâyla çevir" yok (çeviri rotası e-posta alanlarını alır); gerekirse `translate` rotasına `sms` alanı.
3. Kayıt reddi `campaigns.sms_too_long` panelde açık dil sekmesinin alanına yazılır (sunucu hata alanını panele taşımıyor); iki dil de uzunsa önce açık olan gösterilir.

**Güvenlik incelemesi düzeltmeleri** (KRİTİK/YÜKSEK yok)
- ORTA, SMS uzunluğu her alıcı dilinde: `smsVariantsOf` / `assertCampaignSmsFits` / `longestSmsOf` (`workflows/campaigns/sms-length.ts`) her vitrin dilinde alıcıya gerçekte gidecek metni (`contentLocaleFor` + `contentIn`) o dilin selamlaması ve ret satırıyla, en uzun adla sayar. Kayıt (`checkContent`), başlatma/zamanlama (`assertReady`, ret satırı sonradan uzadıysa) ve `audience-preview` (en büyük parça sayısı) bunu kullanır. `untranslated: source` iken Türkçe metin İngilizce satırla da ölçülür, aşarsa alan `sms_text`. Panel kitle sayımında "En uzun SMS ... N parça; sınır 3" satırı (aşınca kırmızı).
- DÜŞÜK, İngilizce ret satırının numarası: pazarlama bölümü denetimi Türkçe satırdaki dört ve daha uzun her rakam dizisini İngilizce satırda da ister, yoksa `platform_settings.opt_out_number_mismatch` (alan `sms_opt_out_translations.en`). Panel ret metni kartı aynı denetimi yazarken gösterir, Kaydet kapanır.
- Testler: `sms-locale.unit.spec.ts` (kaynak dilde gönderim, sonradan uzayan satır, en uzun parça), `marketing-opt-out.unit.spec.ts`; panel `audience-count.spec.tsx`, `bulk-message-settings-card.spec.tsx`.

### Röle sağlamlığı durumu (2026-11-30, dal `oguzhan/e-posta-role-saglamlik`): belirsiz talep işareti + kademeli kota; PR açık

**1. Belirsiz talep işareti (yukarıdaki "bilinen kalan risk" kapandı)**
- Göç `email-sending/Migration20261201170000`: `email_relay_message.uncertain_at`. SES çağrısı belirsiz biterse (zaman aşımı, 5xx, soket, kimliksiz cevap, SDK'nın iki denemesi; sınıflama `ses-errors.ts` değişmedi) talep işaretlenir, kredi düşülü kalır, mağazaya **kalıcı** `uncertain` (409, `email_relay.uncertain`, `EMAIL_RELAY_FINAL_REFUSALS`'ta) döner. İşaretli talep `STALE_CLAIM_MS` geçse de silinmez (`relay-sql.ts` `claimMessage`); aynı anahtarın her yeniden denemesi `uncertain` alır, ikinci e-posta ve ikinci düşüm yok. İşaret yazılamazsa (veritabanı da düşmüşse) eski davranış: 503 `unavailable`, talep `in_flight`.
- SES aldı ama kayıt yazılamadıysa (`cp.email_relay_sent_unrecorded`) talep yine işaretlenmeye çalışılır: bayatlayıp yeniden alınmaz.
- Çözülme: röle her SES gönderimine `relay_message=<talep kimliği>` etiketi ekler. SNS olayı (`Send`, `Delivery`, `DeliveryDelay`, `Bounce`, `Complaint`; `Reject`, işleme hatası, açılma/tıklama değil) bu etiketle gelirse `settle` eylemi talebe SES kimliğini yazar ve işareti siler (`events.ts`, `workflows/email/ses-events.ts`, log `cp.email_relay_settled`). Bekleyen (`in_flight`) talep de böyle çözülür, bayatlayıp yeniden alınmaz. Sonra aynı anahtar `sent` (ilk SES kimliği) alır.
- Mutabakat belirsizleri saymaya devam eder: `emailUnsettledCounts` `ses_message_id IS NULL AND failed_at IS NULL` olanları sayar; işaretli talepler bu koşula girer (sorgu değişmedi). Olayla çözülen talep sıradan gönderilmiş ileti olur.
- Mağaza (`apps/backend`): `uncertain` kesin ret; outbox satırı `failed`, kod `uncertain` satırda kalır, `messaging.relay_uncertain` hata logu (GlitchTip'e gider), bildirim FAILURE. Yeniden gönderilmez.

**2. Kademeli kota (M1 kalanı)**
- Sabit tablo `lib/email-relay/warmup.ts` `WARMUP_STEPS`: gün 1–3 **200**, 4–7 **1000**, 8–14 **3000**, sonra yalnız `CP_EMAIL_DAILY_CAP` (ikisinden küçüğü her zaman geçerli). Yalnız `marketing` akışı sayılır ve sınırlanır; `transactional` (sipariş, şifre) kademeye hiç takılmaz, gün içindeki işlem iletileri pazarlama hakkını yemez.
- Gün 1: SES'in mağazanın **ilk röle iletisini** aldığı gün (`email_sender.warmup_started_at`, röle ilk başarılı gönderimde bir kez yazar). Alan adı doğrulanıp hiç gönderim yapılmadıysa mağaza 1. gündedir (doğrulama günü değil, ilk gönderim sayılır: hacim geçmişi olmayan alan adı ısınmış sayılmaz).
- Sınır aşılınca 429 `warmup_cap` (yeniden denenebilir); talep bırakılır, kredi düşülmez. Mağaza outbox'ı `daily_cap` ve `warmup_cap`'i (`EMAIL_RELAY_DAY_REFUSALS`) geri çekilme yerine **ertesi UTC gününün ilk yarım saatine** (satır kimliğine göre yayılmış) erteler.
- İtibar: `jobs/email-senders.ts` (10 dk) ısınmakta olan ya da tutulmuş mağazaların son 7 gününü okur (`warmup-check.ts`): SES'in aldığı iletiler ile `email_suppression`'daki kalıcı geri dönme/şikâyet sayıları. Şikâyet > %0,3 ya da geri dönme > %5 (adr/0050 eşikleri) → `warmup_held_at` yazılır, kademe o basamakta durur (log `cp.email_warmup_held`); oran temizlenince başlangıç tutulan süre kadar ileri kayar, kalınan basamaktan devam edilir. Hiç gönderim yokken bastırma varsa tutulur.
- Personel geçersiz kılma: `GET /admin/cp/tenants/:id/email-warmup` (tüm personel: gün, bugünkü sınır, tutma, elle sınır) ve `POST` (sahip+operatör; gövde `{ "limit": number | null }`, `null` kademeye döner; büyük bir sayı ısınmayı bitirir, günlük sınır yine geçerli). Denetim: rota tablosu kaydı + `email_warmup_override` `{from,to}`. **Üst panel arayüz düğmesi yok (Deniz'in alanı).**
- Bilinen sınır: kampanya turu kademeyi bilmez; röle reddedince outbox iletiyi ertesi güne bırakır, kampanya alıcıyı gönderildi sayar (günlerce sürebilir). Kampanya turunu kademeye göre kısmak (kredi `fit` gibi) ve "ısınma" duraklama nedeni sonraki iş.

**Testler**: birim `lib/email-relay/__tests__/warmup.unit.spec.ts` (kademe hesabı, tutma, eşik, `checkWarmups`), `relay-warmup.unit.spec.ts` (akış ayrımı, `warmup_cap`, ilk gönderimde başlangıç, işaretli talep `uncertain`), `relay-credits.unit.spec.ts` (belirsiz → `uncertain`, işaret yazılamazsa `unavailable`), `events.unit.spec.ts` (`settle`), backend `outbox.unit.spec.ts` (`uncertain` kesin, ertesi gün), `relay.unit.spec.ts` (ret okuma); control-plane 13 dosya 269 test yeşil. Entegrasyon `integration-tests/http/email-relay-hardening.spec.ts` (yeni) ve `email-credits.spec.ts` (belirsiz artık 409 `uncertain`) yazıldı, yerelde koşulmadı (CI). control-plane ve backend `tsc` temiz.

**Güvenlik incelemesi düzeltmeleri (2026-11-30, aynı dal).** Yukarıdaki maddelerin şu kısımları değişti:
- **Göç doldurması (ORTA-1):** aynı göç `warmup_sent` (int, varsayılan 0) ve `email_relay_message.sending_at` ekler ve mevcut mağazaları doldurur: röle kaydından (35 gün) eski, `verified`/`paused` gönderici ısınmış sayılır (`warmup_started_at = created_at`, `warmup_sent = 8000` = `WARMUP_DONE_SENT`); daha yeni gönderici SES'in aldığı ilk **pazarlama** iletisinin tarihinden başlar, o iletiler sayılır. Yalnız `warmup_started_at IS NULL` satırlara dokunur; iki kez koşmak bir şey değiştirmez.
- **Kademe hacme de bağlı (ORTA-2):** gün 1 artık SES'in aldığı ilk **pazarlama** iletisidir (işlem e-postası başlatmaz). Basamak gün **ve** rampada gönderilen pazarlama sayısıyla seçilir (küçük olanı): 1000'lik basamak için en az 300, 3000'lik için 2000, rampanın bitmesi için 8000 gönderim (`WARMUP_STEPS[].minSent`, `WARMUP_DONE_SENT`). Az gönderen mağaza gün geçse de düşük basamakta kalır; ilk büyük kampanyası yine yayılır. Sayaç `email_sender.warmup_sent`, rampa bitene kadar her başarılı pazarlama gönderiminde artar (`noteWarmupSend`, eski `startWarmup` yerine). İtibar denetimi gün ya da hacim olarak rampadaki herkesi okur.
- **Akış beyaz listesi (DÜŞÜK-1):** `packages/types` `EMAIL_TRANSACTIONAL_TEMPLATES`; röle `transactional`'ı yalnız bu şablonlar için kabul eder, başka şablon `marketing` sayılır (kredi + kademe + pazarlama yapılandırma kümesi). Bilinen pazarlama şablonu `transactional` beyan edilirse yine `invalid`. Mağaza arka ucunda akış belirtilmemişse `marketing` (`relay.ts`, `notification-email`, outbox). Backend birim testi iki listeyi şablon türleriyle birebir tutar.
- **`sending_at` (DÜŞÜK-2):** talep SES çağrısından **önce** `sending_at` ile işaretlenir; böyle talep bayat sayılıp silinmez. Belirsiz işareti de yazılamazsa mağaza önce `in_flight`, bayatlık süresi geçince kalıcı `uncertain` alır; ikinci e-posta yok. `sending_at` yazılamazsa SES çağrılmaz, kredi iade, talep bırakılır, `unavailable`.
- **İtibar denetimi sayfalı (DÜŞÜK-3):** `warmingSenders` `id > after` ile 100'lük sayfalar; ilk 100 sınırı kalktı.
- **Ertesi gün bekleyişi (BİLGİ-1):** `daily_cap`/`warmup_cap` ertelemeleri deneme sayacını artırmaz; satır yalnız 30 günlük olunca (`OUTBOX_DAY_WAIT_MAX_MS`) bırakılır. Ertesi gün yayılması 1 saate çıktı (satır kimliğinden, gece yarısı hepsi birden denemez).
- **`limit: 0` (BİLGİ-2):** bilinçli: 0 o mağazanın pazarlamasını durdurur (işlem e-postası gider). Rota yanıtında `marketing_paused: true` ve `sent` (rampadaki gönderim) alanları.

### M4 durumu (2026-11-30, dal `oguzhan/e-posta-m4-otomasyon`): uygulandı, PR açıldı; kalanlar aşağıda

**Kararlar**
- Akış kurucu yok ("basit alternatif"): dört hazır otomasyon, her biri aç/kapa + 1–2 değer, **hepsi varsayılan kapalı** (ayarı açmayan mağaza bugünküyle aynı). Ayarlar yeni bölüm `automations` (pazarlama bölümüne eklenmedi: o tip açık PR #572'nin fikstüründe). Kaydetme mevcut `POST /admin/platform-settings/automations` ile, denetim kaydı komşu bölümlerdeki gibi; destek oturumu bu bölümü okumaz/yazmaz.
- Dördü de **ticari ileti** (`kind: commercial`): yalnız e-posta izni olan, bastırılmamış adrese; tek tıkla çıkış ve ticari alt bilgi; röle açıkken `marketing` akışından gider ve M2 kredisinden düşer. Yorum isteği de pazarlama sayıldı: depodaki hukuk notlarında (docs/12, §8) onu işlem iletisi sayan bir hüküm yok; avukat aksini derse şablonun `kind`'ı tek satırda değişir.
- Sınırlar (sabit, kodda): alıcı başına **günde en çok bir** otomasyon e-postası (otomasyonlar arası), **09:00–21:00** (Türkiye) dışında gönderim yok, her sebep bir kez: `automation_send` tablosunda `(otomasyon, konu, dönem)` tekil; anahtar gönderimden önce alınır, kesin sonuç (gönderildi, izin yok, bastırılmış, gitmiş) tutar, geçici sonuç (kanal kapalı, günlük kota, kredi bitti, sağlayıcı hatası) anahtarı geri verir. Kredi biterse, kota dolarsa ya da kanal kapanırsa koşu durur ("beklemede"; zil M2'nin `email-credits` işinden).
- Açınca geçmişe yazılmaz: hoş geldin son 3 günün izinlerine, yorum isteği son 7 günün teslimlerine, fiyat düşüşü son 3 günde kaydedilen fiyatlara bakar.
- **Hoş geldin:** bülten kutusu (`newsletter`) ya da hesap formundan (`account`) verilen e-posta izni; gecikme 0–72 saat (varsayılan 1); adres başına ömür boyu bir kez; isteğe bağlı kupon: mağazanın seçtiği **etkin, kodlu, otomatik olmayan** kampanya; gönderim anında etkin değilse e-posta kuponsuz gider. Ödeme adımındaki izin (`checkout`) hoş geldin almaz.
- **Yorum isteği:** kargo `delivered_at`'inden N gün sonra (1–60, varsayılan 7), sipariş başına bir; en çok 3 ürün, her biri ürün sayfasının `#degerlendirmeler` bölümüne.
- **Geri kazanma:** son siparişi (iptal ve taslak değil) N günden eski (30–365, varsayılan 90) ama 180 gün daha eski olmayan üye; **son sipariş başına bir** (yeniden alıp yeniden uzaklaşan yeniden davet edilir); isteğe bağlı kupon.
- **Fiyat düşüşü:** sinyal **istek listesi** (`wishlist`, yalnız üye). Stok bildirimi aboneleri alınmadı (o ürün zaten alınamıyor). Fiyat geçmişinden (`price_record`, mağazanın para birimi) çizgi eklendiğindeki fiyat ile yeni fiyatın başladığı andan önceki 10 günün (`DISCOUNT_RULE`, Fiyat Etiketi md. 11/1) en düşük fiyatının **küçüğü** "önceki fiyat" sayılır; düşüş ≥ %X (5–50, varsayılan 10) ise bir kez (çizgi + fiyat satırı başına). Bir gün yükseltip geri indirmek düşüş sayılmaz; e-postadaki "önceki fiyat" mağazanın indirim etiketinin gösterebileceğinden yüksek olamaz. Fiyatlar mağazanın para biriminde olduğundan pazarı başka para birimiyle fiyatlanan müşteri (yurt dışı satış açıkken İngilizce hesap, son siparişi başka para biriminde) atlanır; gönderim anında yeniden denetlenir (inceleme ORTA 1; o pazarın fiyat geçmişinden hesap kur değişimini düşüş sayacağı için alınmadı).
- Toptancı müşterilere (etkin hesap) otomasyon gitmez (ADR-0068 karar 16, sepet hatırlatma gibi).

**Yapılanlar**
- Modül `marketing-automations` (göç `Migration20261130233000`, `automation_send`: kimlikler, alıcının anahtarlı özeti, sonuç; adres yok; 400 gün sonra silinir; KVKK silmede müşteriyle silinir), ayar bölümü `automations`, şablonlar `automation.welcome|review_request|winback|price_drop` (tr/en metinler `lib/messaging/automation-texts.ts`; panelde Bildirimler > Müşteri mesajları'nda dil başına düzenlenir, adr/0089), röle pazarlama listesi (`EMAIL_MARKETING_TEMPLATES`) güncellendi.
- Kurallar `lib/marketing-automations/rules.ts` (saat, pencereler, `priceDropOf`), seçim `workflows/marketing/automations/candidates.ts` + `price-drop.ts`, gönderim `send.ts` (iş akışı `marketing-run-automation`), ileti yükleyici `loader.ts` (adres yalnız gönderirken: üyeninki ya da bülten izninin şifreli adresi), liste `summary.ts`.
- İş `jobs/marketing-automations.ts` (30 dk; kilit `marketing-automations`; askıda/kısıtlı mağazada ve vitrin adresi yokken göndermez; parti 100).
- Rota `GET /admin/marketing-automations` (altı otomasyon: dördü + terk edilmiş sepet + stok geldi; durum, anahtarın yeri, son 30 gün gönderilen sayısı, toplu).
- Panel: Ayarlar > Pazarlama > **Otomasyonlar** sekmesi (liste, aç/kapa, değerler, "Metni düzenle" mevcut mesaj penceresini açar).
- Testler: birim `lib/marketing-automations/__tests__/rules.unit.spec.ts`, `workflows/marketing/automations/__tests__/send.unit.spec.ts` (tek gönderim, günlük aralık, izinsiz, kredi bitince anahtarın geri verilmesi, hata, toptancı), `jobs/__tests__/marketing-automations.unit.spec.ts` (varsayılan kapalı, gece, askı, vitrin yok, kredi bitince durma); entegrasyon `integration-tests/http/marketing-automations.spec.ts` (hoş geldin uçtan uca; yerelde koşulmadı); panel vitest `automations-card.spec.tsx`.

**Kalanlar**
1. Blok editör (PR #572) birleşince otomasyon gövdeleri editöre taşınır; şimdilik konu/ön başlık/başlık/giriş metni düzenlenir.
2. Otomasyon başına gecikmeli ikinci adım, A/B, ölçüm (M5), "beklemede" durumunun panelde rozeti (kredi bitince).
3. Fiyat düşüşü için misafir sinyali (vitrinde görüntülenen ürün) yok; yalnız üyenin istek listesi.
4. Güvenlik incelemesi yapıldı (KRİTİK/YÜKSEK yok); ORTA ve DÜŞÜK bulgular kapandı: fiyat düşüşü yalnız mağaza para biriminde alışveriş edene; `deliver()`'a sebebin sabit kimliği (`otomasyon|konu|dönem`) gider, sağlayıcının aldığı e-posta anahtar geri verilse de ikinci kez gitmez; atılan hata yalnız bilinen geçici durumda (bağlantı, veritabanı yeniden dene kodları) anahtarı geri verir, gerisi `error` olarak kalır; hoş geldin, yorum isteği ve fiyat düşüşü okumaları denenmiş sebepleri SQL'de dışarıda bırakır (`NOT EXISTS`, kararlı sıra); kupon kampanyanın tarihleri ve bütçesiyle de denetlenir; KVKK silmede satırlar adres özetiyle de silinir.
5. Bilgi (inceleme): günlük bir e-posta sınırı yalnız bu dört otomasyonu sayar, sepet hatırlatma ve stok geldi bildirimi ayrı akışlardır, sayılmaz. Hoş geldin kuponu tek ortak koddur: mağazaya kampanyada müşteri başına kullanım sınırı (Medusa bütçesi `use_by_attribute`) önerilir; panel ipucu sonraki iş. Geri kazanma sorgusu `order` üzerinde `(customer_id, created_at)` dizinine dayanır; Medusa çekirdek tablosu olduğundan göç yazılmaz, büyük mağazada yavaşlarsa ölçülüp ayrı karar verilir.
### M6 durumu (2026-11-30, dal `oguzhan/e-posta-m6-yonlendirme`): üst panel, mağaza arka ucu ve panel kartı bitti; PR açık, CI ve güvenlik incelemesi bekliyor

**Kararlar**
- Tek alım kuralı (alıcı süzgeci yok, doğrulanmış tüm alan adlarımız): S3 eylemi (`SES_INBOUND_BUCKET`, SSE-KMS, 1 gün yaşam) + SNS konusu (`SES_INBOUND_TOPIC_ARNS`, `SignatureVersion=2`) → `POST /hooks/ses-inbound`. Alan adı başına kural çağrısı yok (SES v1 API'si gerekmez); yönlendirmesi kapalı alan adına gelen ileti silinir. `@aws-sdk/client-s3@3.1169.0` eklendi (pnpm-lock değişti).
- Yönlendirme mağazanın kendi SES tenant'ı ve ayrı `forwarding` configuration set'iyle gider (görev metni; §6.1'deki "ayrı tenant" yerine); kredi/kota düşmez, günlük sınır `CP_EMAIL_FORWARD_DAILY_CAP` (200). Bu yolun olayları mağazanın bastırma listesine yazılmaz (güvenlik incelemesi O5, aşağıda).
- MX kaydı gönderen kartına eklenmedi (Google kullanan mağazanın postasını bozardı); şemaya `purpose: inbound_mx` eklendi, yalnız yönlendirme görünümü gösterir.
- Tenant API rota tablosu yalnız sabit yol + GET/POST aldığı için tek uç: `GET|POST /tenant-api/v1/email/forwarding` (gövde `action` ayrımlı, `packages/types/src/control-plane/email-forwarding.ts`).
- Hedef onayı bağlantı değil 6 haneli kod (bağlantı tarayıcıları tıklamasın, herkese açık sayfa gerekmesin): anahtarlı özet, 24 sa, kod başına 5 deneme, 1 dk yeniden gönderim; günlük kod/deneme sınırları aşağıda (O1). Hedef adres zarfla mühürlü (`CP_MASTER_KEY`) + anahtarlı özet; panele yalnız maskeli döner.
- Mağaza tarafında yazma yalnız sahip, okuma sahip+yönetici, destek oturumuna kapalı.

**Yapılanlar (commit'ler)**
- `3ab857d12` üst panel: `lib/email-forwarding/` (rewrite: From "Ad via Mağaza <yonlendirme@alan>", Reply-To, DKIM/ARC/Return-Path/Message-ID/X-SES-* atılır, `X-QT-Forwarded` döngü işareti, 30 Received sınırı; forward: verdict FAIL (spam, virüs, DMARC reject) reddi, onaysız hedef reddi, hedef=mağaza alan adı ve `yonlendirme@` döngü reddi, günlük sınır, (SES messageId, hedef) başına tek gönderim, SES hatasında talep geri verilir ve ileti S3'te kalır (kanca 500, SNS yeniden dener); mx: DNS'ten okuma; manage: saf karar; bucket: S3 + sahte), göç `email-sending/Migration20261130230000` (4 tablo), iş akışları `workflows/email/forwarding.ts` (kod e-postası telafili) ve `forward-received.ts`, rotalar, izin listesi, ortam örneği, `SesApi.sendRaw`.
- `f7c8cc753` üst panel entegrasyon testi `integration-tests/http/email-forwarding.spec.ts` (yerelde koşulmadı).
- `6e9507ae2` mağaza arka ucu: `lib/control-plane/email-forwarding.ts`, `GET|POST /admin/messaging/email-forwarding`, izin kuralları + `permissions.unit.spec.ts`, destek kapalı listesi, tr/en hata cümleleri.
- `6539d3b12` panel: `apps/panel/src/features/email-forwarding/` (api, kart, hedefler, kurallar, spec), Ayarlar > E-posta sayfasına kart (`notifications-page.tsx`), tr/en `emailForwarding.*`.
- `8a69715a9` panel spec düzeltmesi: kart yüklenirken de başlığı iskeletle çiziyor, spec başlığı bekleyince veri gelmeden denetliyordu; artık alan adını taşıyan açıklamayı bekliyor (kart kodu değişmedi).
- KVKK envanteri §5: `email_forwarding`/`email_forward_route`, `email_forward_target` (mühürlü adres + özet, kod özeti), `email_forward_message` (35 gün) satırları ve S3'teki ham ileti (en çok 1 gün) maddesi.

**Koşulan testler:** üst panel `lib/email-forwarding/__tests__` (47 yeşil), `route-allowlist`, `push-target`, `route-table`, `workflows store`, `email-relay/__tests__` yeşil; backend `email-forwarding.unit.spec.ts`, `permissions.unit.spec.ts`, `support-access routes`, `errors/messages` yeşil; panel `src/features/email-forwarding` + `house-rules.spec.ts` 14/14 yeşil, eslint temiz. `early-refusals.unit.spec.ts` yerelde 5/9 kırmızı (`status: 0`, soket düzeyinde yanıt yok); dal video yükleme yoluna dokunmuyor (`lib/errors/messages`'a yalnız anahtar eklendi) ve `dev` CI'da yeşil: ortam kaynaklı, dalla ilişkisiz.

**Kalanlar**
1. CI'da tip denetimi: yerelde tam typecheck koşulmadı; üst panel `MedusaService` üretilen yöntem adları (`listEmailForwardings`, `createEmailForwardTargets`…) ve `stateOf` imzası ilk denetlenecek yerler. Üst panel entegrasyon testi de ilk kez CI'da koşacak.
2. `security-reviewer` birleşmeden önce (gelen posta, mühürlü adres, kanca imzası).
3. Canlı önkoşulları: alım kural seti (tek kural, S3 eylemi + SNS, **`ScanEnabled: true`**: kararsız bildirim düşer), KMS'li kova + 1 günlük yaşam kuralı, SNS konusu + `POST /hooks/ses-inbound` aboneliği, IAM `s3:GetObject/DeleteObject`, `forwarding` configuration set; ortamda `SES_INBOUND_BUCKET`, `SES_INBOUND_TOPIC_ARNS`, `SES_CONFIGURATION_SET_FORWARDING`, `CP_EMAIL_FORWARD_DAILY_CAP` (varsayılan 200).

**Güvenlik incelemesi düzeltmeleri (2026-11-30, security-reviewer; KRİTİK/YÜKSEK yok)**
- O1 kod e-postası ve deneme sınırı: adres özeti başına günde ≤5 kod, mağaza başına günde ≤10 kod e-postası, adres başına günde ≤15 deneme (kod başına 5 sürer). Sayaçlar üst panel DB'sinde `email_forward_counter` (kiracı, kapsam, UTC gün; tek deyimde sınır altındaysa artar); hedef silinince kalır, yeniden eklenen adres aynı gün sayılmaya devam eder. Yeni ret: `code_limit` (429). Sayaç UTC gününe bağlıdır (24 saatlik kayan pencere değil): gün dönümünde en çok iki günlük hak üst üste gelir.
- O2 yanlış kod yarışı: deneme, kod karşılaştırılmadan önce tek `UPDATE … SET code_attempts = code_attempts + 1 WHERE … AND code_attempts < 5 RETURNING code_hash` ile alınır; doğru kod da bir deneme harcar.
- O3 SNS sertifika adresi: ana makine tam olarak `sns.<konunun bölgesi>.amazonaws.com` (bölge biçimi; `sns.s3…` reddedilir), yol `/SimpleNotificationService-…pem`, kullanıcı/parola boş; abonelik bağlantısı da konunun bölgesinde. `/hooks/ses` (M1) için de geçerli.
- O4 başlık kaçırma: katlama dışında alan içinde tek başına CR ya da LF, ya da RFC 5322 dışı alan adı (`^[!-9;-~]+$`) → ileti `malformed`, düşer.
- O5 yönlendirmenin SES tenant'ı: ana oturum kararı ayrı "forwarding" tenant'ıydı; bir kimliğin birden çok tenant'a ilişkilendirilebildiği AWS SES v2 belgesinden bu oturumda doğrulanamadı (belgeye erişim yoktu), görev gereği **ikinci yol** seçildi: `stream=forwarding` etiketli olayların (yönlendirme ve kod e-postası) geri dönme/şikâyeti mağazanın bastırma listesine yazılmaz. **Açık risk:** gönderim yine mağazanın tenant'ından çıktığı için SES'in tenant itibarı ölçümü ve otomatik duraklatması bu şikâyetleri sayabilir; canlıdan önce AWS belgesiyle doğrulanıp mümkünse ayrı tenant'a geçilir (adr/0090 Ek).
- O6 yeniden doğrulama: `set`, `add_target`, `verify_target`, `add_route` `requireReauth` (X-Reauth-*, 428) ister; panel `withReauth` ile pencereyi açar, vazgeçmede hata göstermez.
- D1 bellek: üst sınır 25 MB; kanca süreç başına 3 yuvalı semafor (20 bekleyen, ötesi 503: SNS sonra yeniden dener); SES'e giderken üçüncü kopya kaldırıldı.
- D2 gönderen adı: `\p{Cf}` silinir, ad 60 karaktere kesilir, sonra " via <mağaza>" eklenir (röle `mailbox` da `\p{Cf}` siler).
- D3 karar yoksa: spam ya da virüs kararı olmayan bildirim `unscanned` olarak düşer (fail-closed).
- D4 kalıcı SES hatası: `MessageRejected`/`BadRequestException` → `rejected`, ileti silinir, 200 (SNS yeniden denemez); talep ve günlük hak geri verilir.
- D5 günlük sınır yarışı: günlük hak `email_forward_counter`'dan tek deyimde alınır (talepten sonra; sınırdaysa talep geri verilir); görünümdeki "bugün" sayısı da bu sayaçtan okunur.

**M6 O5 takip (2026-11-30, dal `oguzhan/e-posta-takipler`): yönlendirme ortak tenant'tan gider**
- AWS belgesi (SES tenants rehberi, `CreateTenantResourceAssociation`) doğrulandı: bir kaynak birden çok tenant'a ilişkilendirilebilir; gönderimde SES, tenant'ın kimliği ve configuration set'i kullanma iznini denetler. Yukarıdaki "ikinci yol" yerine tercih edilen yol uygulandı.
- Platform genelinde tek yönlendirme tenant'ı: `SES_FORWARDING_TENANT` (varsayılan `qt-forwarding`; `qt-ten_` ile başlayamaz, mağaza tenant'ıyla karışmasın). Yönlendirmeler ve hedef kod e-postaları bu tenant adıyla gider (`forward.ts`, `workflows/email/forwarding.ts`).
- Yönlendirme açılınca (`workflows/email/forwarding-tenant.ts`, ayar kaydından önce): tenant yoksa oluşur (`ensureTenant`, `SuppressionScope=TENANT`), ortak `forwarding` configuration set'i ve mağazanın alan adı kimliği ilişkilendirilir (`ensureAssociated`; `AlreadyExistsException` = zaten var). Kapanınca kimliğin ilişkisi kaldırılır. Telafi: ayar kaydı düşerse bu çalışmanın eklediği ilişki kaldırılır, kaldırdığı geri eklenir. Kod e-postası öncesinde de ilişki sağlanır (hedef, yönlendirme açılmadan doğrulanır); ilişki bir sonraki kapatmaya ya da kaldırmaya kadar kalır.
- Ortak configuration set ilişkisi tek mağaza için kaldırılmaz (diğer mağazaların yönlendirmesi durur).
- Kurulum kaldırma / kalıcı silme (`retireSender`): önce kimliğin yönlendirme tenant'ından ilişkisi kaldırılır; bu düşerse hiçbir şey silinmez (`kept`, adım `forwarding_tenant`), yeniden çalıştırma bitirir. Sonra mağaza tenant'ının ilişkileri, kimlik, tenant.
- Yönlendirme tenant'ı SES tarafından duraklatılırsa (`Sending Status Disabled`) mağaza duraklatılmaz; `cp.email_forwarding_tenant_pause` hata logu düşer (`ses-events.ts`).
- ~~Bedeli: yönlendirme tenant'ının bastırma listesi tüm mağazalarda ortaktır.~~ PR #582 incelemesinde (O-1) kaldırıldı: tenant SES'in kendi bastırmasını tutmaz, durdurma mağaza başına bizde (aşağıda).
- `SesApi`'ye `ensureTenant`, `ensureAssociated` eklendi (gerçek istemci SDK 3.1169 tiplerinden: `CreateTenantCommand`, `CreateTenantResourceAssociationCommand`, `DeleteTenantResourceAssociationCommand`); sahte SES, ilişkisi kalan kimliği silmez (sıra hatası testte yakalanır).
- Canlı önkoşulu: AWS anahtarına `ses:CreateTenant`, `ses:CreateTenantResourceAssociation`, `ses:DeleteTenantResourceAssociation`; `forwarding` configuration set'i hesabımızda (env.example).
- Testler: `lib/email-forwarding/__tests__/ses-tenant.unit.spec.ts` (ilişki, tekrar, ayırma, teardown sırası, env), `forward.unit.spec.ts` (gönderim tenant'ı); entegrasyon `email-forwarding.spec.ts`'e yeni durum (açıkken ilişki var, gönderim `qt-forwarding`, kapanınca ilişki yok; yerelde koşulmadı).

**PR #582 güvenlik incelemesi (2026-11-30, `security-reviewer`; KRİTİK/YÜKSEK yok), kapatılanlar** (commit 1ecd25616)
- O-1 ortak bastırma listesi: `ensureTenant` yönlendirme tenant'ını `SuppressionScope=TENANT`, `SuppressedReasons=[]` ile kurar, var olanı `PutTenantSuppressionAttributes` ile aynı hale getirir. `stream=forwarding` olaylarında kalıcı geri dönme/şikâyet yeni `forward_stop` eylemi olur (`events.ts`): yalnız o mağazanın o adresteki hedefi durur (`email_forward_target.stopped_reason/stopped_at`, `pending`'e döner, kod alanları boşalır; yeni kodla onaylanınca temizlenir). Panel hedef satırında "Durduruldu" + sebep (`emailForwarding.targets.status.stopped`, `targets.stopped.*`, tr/en).
- O-2 tek mağaza ortak itibarı düşürmesin: şikâyet ve kalıcı geri dönmeler mağaza başına günlük sayılır (`email_forward_counter`, `stops:complaints`/`stops:bounces`); 3 şikâyet ya da 10 geri dönmede (`FORWARD_AUTO_OFF_AT`, `lib/email-forwarding/stops.ts`) yönlendirme kapanır (`auto_off_reason/auto_off_at`), kimlik tenant'tan ayrılır, `cp.email_forwarding_auto_off` hata logu ve `email_forwarding.auto_off` denetim satırı (`workflows/email/forward-stops.ts`, mail-domain kilidi altında). Panel kartı sebebi gösterir (`emailForwarding.autoOff.*`); sahip yeniden açınca sebep temizlenir. SNS tekrarı iki kez sayılır (kabul: sınır yalnız erken kapanır).
- O-3 kalıcı silmede yönlendirme verisi: `remove_email` artık ayar, hedef, kural, ileti kimliği ve sayaç satırlarını kalıcı siler (`lib/email-forwarding/forget.ts`); gönderen satırı yoksa da. `docs/kvkk-envanter.md` güncellendi.
- O-4 eşitleme yarışı: `syncMailboxesToTenant` mağaza başına kendi advisory kilidiyle (`withMailboxSyncLock`, `mailbox-sync:<mağaza>`; mail-domain kilidinden ayrı) çalışır; satır yalnız okunan durumdayken yazılır (`updateMailboxAccounts({ selector: { id, status } })`, değişmişse `raced` sayılır); 10 dakikalık iş, bu geçişte dokunulmayan her `suspended` kutuya sağlayıcıda yeniden `setActive(false)` gönderir.
- D-1 From yalıtımı: `sendRaw` `FromEmailAddress` (= `yonlendirme@<mağaza alan adı>`) taşır; yeniden yazılmış iletinin tek From'unun alan adı mağazanınki değilse gönderilmez (`from_mismatch`, `fromDomainOf`).
- D-2 bağ yarışı: `POST /tenant-api/v1/email/forwarding`'in bütün eylemleri mail-domain kilidi altında.
- D-3 telafisiz bağ: kod e-postası için kurulan ilişki, yönlendirme kapalıysa gönderimden sonra (başarılı ya da hatalı) kaldırılır.
- D-4 tenant adı değişimi: bağlanan tenant adı `email_forwarding.ses_tenant_name`'e yazılır (göç `email-sending/Migration20261201090400`: `stopped_*`, `auto_off_*`, `ses_tenant_name`); kapatma ve kurulum kaldırma bu adı kullanır, açarken eski ad farklıysa önce ondan ayrılır.
- D-5 iş kaynaklı askı/açma denetimi: değişiklik olan her eşitleme `cp.mailbox_sync_changed` info logu yazar (mağaza, sebep `job`/`staff`, hizmet durumu, hak, açılan/askıya alınan/yeniden etiketlenen/yarışan sayıları; adres yok).
- B-1 (bilgi): personelin `staff` sebebiyle askıya alma yolu henüz yok; göç var olan askıları `tenant` etiketliyor. Canlı ön koşulu: göçten önce elle askıya alınmış kutu var mı bakılır; varsa göçten sonra `suspended_reason='staff'` yapılır (yoksa mağaza yeniden açılınca açılırlar).
- Canlı ön koşulu (ek): AWS anahtarına `ses:PutTenantSuppressionAttributes`. `qt-forwarding` daha önce bastırma sebepleriyle kurulmuşsa ilk yönlendirme açılışı düzeltir; kurulumda `aws sesv2 get-tenant` ile `SuppressedReasons` boş mu bakılır.
- Testler (yerel, hepsi yeşil): `stops.unit.spec.ts`, `forget.unit.spec.ts`, `email-relay/__tests__/ses-client.unit.spec.ts` (gerçek istemcinin istekleri), `events.unit.spec.ts`, `rewrite.unit.spec.ts` (`fromDomainOf`), `forward.unit.spec.ts` (From), `ses-tenant.unit.spec.ts`, `mailbox/__tests__/review.unit.spec.ts` (kilit, koşullu yazım, yeniden gönderme, log); panel `email-forwarding-card.spec.tsx` + `house-rules`. Entegrasyon `integration-tests/http/email-forwarding-stops.spec.ts` (O-1, O-2, D-3, D-4, O-3; yerelde koşulmadı, CI).

### M5 durumu (2026-11-30, dal `oguzhan/e-posta-m5-olcum`): uygulandı, PR açıldı; kalanlar aşağıda

**Kararlar**
- **Tek yol: mağaza arka ucunun kendi pikseli ve imzalı tıklama yönlendirmesi** (SES Open/Click olayları değil). Neden: taşıyıcıdan bağımsız (Resend, Mailpit, mağazanın SMTP'si, röle hepsinde aynı çalışır), canlı bugün Resend'de ve SES canlı erişimi şirketten sonra; sayaç mağazanın kendi veritabanında, üst panele yeni çekme/itme yolu ve `events.ts`/`hooks/ses` değişikliği gerekmedi (M6 ile çakışma yok). SES pazarlama configuration set'inde Open/Click açmak gerekmez (açılırsa çift sayım olur; açılmamalı).
- Ölçüm yalnız **ticari e-posta**da ve yalnız `deliver()` içinden (kampanya + `cart.reminder` + `marketing.announcement`; M4'ün ticari şablonları da değişiklik gerekmeden ölçülür). İşlem e-postası, SMS, deneme gönderimi ve önizleme ölçülmez. `BACKEND_URL` yoksa ölçüm yok.
- Sayaç anahtarı: kampanya `campaign:<id>`; otomasyon `template:<şablon>:<YYYY-AA>` (UTC ayı). Otomasyon raporu son 3 ayı toplar.
- **Tekil açılma/tıklama tahmini, kişiye bağlanmadan:** her ileti rastgele, hiçbir yerde saklanmayan bir nonce taşır; ilk açılış nonce özetinin 65.536 yuvadan birini işaretler, işaretli yuva sayısından doğrusal sayımla (linear counting) tekil sayı tahmin edilir (20.000 iletide hata < %2, birim testi). Yuvalar 1 yıl sonra budanır, tahmin sayaç sütunlarında kalır.
- **Teslim edilen** = ölçülen gönderim − kampanyanın kalıcı geri dönüşleri (rapordaki sayı). Otomasyonlarda geri dönüş/şikâyet/çıkış otomasyon başına bilinmez (adrese göre gelir, otomasyon liste tutmaz): panelde gösterilmez, açıkça yazılır.
- **Kişi bazlı satır yalnız ayar + izinle:** `marketing.email_person_tracking` (varsayılan kapalı) açık **ve** alıcının `email_tracking` izni (yeni izin kanalı, `message_consent` + kanıt zinciri, İYS'ye gitmez) gönderim anında varsa iz alıcının anahtarlı özetini taşır; olay anında ayar ve izin yeniden denetlenir, biri yoksa yalnız sayaç artar. İzin şimdilik müşteri sayfasındaki "İletişim izinleri" kartından personelce, kanıt notuyla kaydedilir.
- Toplu ölçüm ayarı `marketing.email_measure_enabled` varsayılan **açık** (kişisel veri yok); kapatılınca piksel eklenmez, gelen işaretler sayılmaz. adr/0050 §8'deki "açılma pikseli ve tıklama yönlendirmesi kapalı" maddesinin yerini adr/0090 §9 ("ölçüm toplu; kişi bazlı yalnız izin + ayar") alır.

**Yapılanlar**
- Backend (commit c35635038): `lib/email-metrics/` (`token.ts` imzalı işaret: HMAC `PII_HASH_KEY`, tıklamanın imzası hedef adresi kapsar, yalnız mutlak http(s) ≤ 2000 karakter; `rewrite.ts` HTML'deki bağlantıları yönlendirmeye çevirir, çıkış bağlantısına ve mailto/tel/göreli bağlantılara dokunmaz, metin kısmı aynen kalır, piksel `</body>` önüne; `estimate.ts` tahmin ve oranlar). Modül `email-metrics` (göç `Migration20261201090000`: göçe ait `email_metric`, `email_metric_mark` tabloları, tek ifadeyle artırma; model `email_engagement`). `messaging` göçü `Migration20261201090100` (`message_consent(_event).channel` += `email_tracking`; down bu izinleri siler). `deliver()` ölçülen içeriği gönderir, gidince sayar (ölçüm hatası gönderimi durdurmaz). Rotalar: `GET /email-track/open` (her durumda aynı 1×1 GIF, `no-store`), `GET /email-track/click` (imza tutmazsa 400 sayfa, açık yönlendirme yok), `GET /admin/messaging/email-metrics`; kampanya raporuna `engagement`. Hız sınırı: piksel 1200/dk/IP, tıklama 300/dk/IP. Plan koruması kararı: ikisi `open`. KVKK: silmede `eraseEngagements`, kopyada `e_posta_etkileşimleri`, iş `email-metrics-retention` (kişi satırı 90 gün, yuva 1 yıl). Ayarlar `marketing.email_measure_enabled` (açık), `marketing.email_person_tracking` (kapalı). İstek hakkında hiçbir şey (IP, tarayıcı) yazılmaz ya da loglanmaz.
- Testler: birim `lib/email-metrics/__tests__/{token,rewrite,estimate}.unit.spec.ts`, `workflows/email-metrics/__tests__/gate.unit.spec.ts` (24 test: imza/sahte işaret, hedef değiştirme reddi, javascript:/göreli ret, sayaç birleştirme ve tavanlar, izin kapısı: varsayılan kimse adlanmaz, ayar+izin ikisi de gerekir, olay anında geri çekilen izin satır yazdırmaz, ölçüm kapalıyken sayılmaz). Entegrasyon `integration-tests/http/email-metrics.spec.ts` (commit f5aea331e; yerelde koşulmadı).
- Panel (commit b352d9b7e): `features/email-metrics/` (`api.ts`, `engagement-tiles.tsx`, `automation-metrics-card.tsx`, `email-tracking-card.tsx`); kampanya raporunda "Açılma ve tıklama" kartı (`bulk-messages/report/engagement-card.tsx`; ölçüm yoksa açıklama, SMS'te yok); Ayarlar > Pazarlama > yeni "E-posta ölçümü" sekmesi (iki anahtar + otomasyonların son 3 ay oranları); müşteri izin kartına "Kişi bazlı e-posta ölçümü" satırı (kanıt notuyla). Çeviri `emailMetrics.*`, `settings.marketing.tabs.measure`, `customers.consents.channels.email_tracking` (tr, en). Vitest: `email-metrics.spec.tsx`, `consent-card.spec.tsx`'e test.

**Kalanlar**
1. M4 birleşince otomasyon oranları kartı (`AutomationMetricsCard`) "Otomasyonlar" sekmesine de konabilir (bugün "E-posta ölçümü" sekmesinde; M4 ile dosya çakışmasın diye ayrı sekme).
2. Vitrinde `email_tracking` iznini müşterinin kendisinin vermesi/geri çekmesi (hesabım > iletişim izinleri) ve izin metni (avukat): ayrı vitrin işi. Kişi bazlı satırlar bugün panelde gösterilmez (yalnız KVKK kopyasında); müşteri iletişim geçmişinde gösterimi sonra.
3. Apple Mail gizlilik koruması açılmaları, güvenlik tarayıcıları tıklamaları şişirir: "tahmini" diye yazılıyor; bot/ön yükleme süzgeci yok.
4. ~~Birleşmeden önce `security-reviewer`~~ çalıştırıldı (aşağıda "Güvenlik incelemesi").

**Güvenlik incelemesi (security-reviewer, 2026-11-30): KRİTİK/YÜKSEK yok; bulgular commit a16a308c8 ile kapatıldı**
- ORTA, KVKK silmesinden sonra `email_tracking` izni kalıyordu, gönderilmiş bir işaret kişi satırını yeniden yazabiliyordu: `eraseEngagements` artık adreslerin `email_tracking` iznini geri çeker (`revokeByHash`, kaynak `panel`, kanıt `kvkk_erasure`; İYS'ye gitmez); silmeden sonra kişi belirteçli açılış yalnız sayacı artırır (birim + entegrasyon testi).
- DÜŞÜK, aynı işaret sınırsız tekrarla sayaçları şişirebiliyordu: iletinin açılması/tıklaması (`nonce+tür`) dakikada bir sayılır; kilit hız sınırının ortak deposunda (`sharedRateLimitStore`, Redis ya da bellek). Aynı iletideki iki ayrı bağlantıya bir dakika içinde tıklanırsa tek tıklama sayılır (bilinçli).
- DÜŞÜK, işaretlerin bitişi yoktu: imzaya dahil bitiş (`exp`, gönderimden 396 gün ≈ 13 ay; biçim `<anahtar>.<nonce>.<kişi>.<exp>.<mac>`, imza `v2`). Süresi geçmiş açılış sayılmaz, tıklama yönlenir ama sayılmaz. Eski (bitişsiz) işaretlere geriye uyum yok: özellik yayımlanmadı, hiç gönderilmiş işaret yok.
- Not, `unescapeAttribute` sayısal karakter başvurularını (`&#47;`, `&#x2F;`) çözmüyordu: artık çözer (geçersiz kod noktası olduğu gibi kalır) ve bağlantı yalnız çözüldükten sonra http(s) mi diye yargılanır.
- BİLGİ, avukat listesine (§8): toplu ölçüm varsayılan **açık**; piksel isteğinde IP adresi saklanmasa da istek anında işlenir. AB'de CNIL ve benzeri görüşler açılma pikselini (toplu olsa bile) çerez benzeri izleme sayıp onay arayabilir; Türkiye'de KVKK/ETK açısından toplu ölçümün aydınlatma metninde anılması ve varsayılanın açık kalıp kalamayacağı avukata sorulacak. AB'ye satış başlarsa varsayılan kapalı ya da onaylı yapılabilir (ayar zaten var).
- BİLGİ: Apple Mail Privacy Protection iletileri sunucuda önceden yükler; açılma oranı gerçeğin üstünde görünür (tıklama etkilenmez). Panel oranları "tahmini" diye yazar; tıklama oranı daha güvenilir ölçüttür.

### M7 durumu (2026-11-30, dal `oguzhan/e-posta-m7-posta-kutusu`): uygulandı, PR açıldı; kalanlar aşağıda

**Kararlar**
- Sağlayıcı arayüzü `apps/control-plane/src/lib/mailbox/provider.ts` (`MailboxProvider`: alan adı ekle/kaldır, DNS kayıtları, MX ana makineleri, kutu oluştur/sil, askıya al, şifre, sınırlar, kullanım, takma ad, web postası). Uygulamalar `mailcow.ts` (REST `/api/v1`, `X-API-Key`; mailcow-dockerized `data/web/api/openapi.yaml`'dan doğrulandı: yazma 200 + ileti dizisi, `danger` + dil anahtarı; kutu başına `edit/rl-mbox` saatlik sınır, sınır konamazsa kutu geri silinir; yönlendirme izlenmez, çağrı başına 10 sn, cevap 256 KB) ve `fake.ts`. Ortam `CP_MAILBOX_PROVIDER=mailcow|fake`, `MAILCOW_URL`, `MAILCOW_API_KEY`, `MAILCOW_MX_HOST`, `MAILCOW_WEBMAIL_URL`, `CP_MAILBOX_QUOTA_MB` (5120), `CP_MAILBOX_SENDS_PER_HOUR` (100), `CP_MAILBOX_EXTRA_PRICE` (kuruş, 2500) (`lib/mailbox/env.ts`, `env.example`).
- Plan: yeni limit anahtarı `mailboxes_included` (grant, aylık değil; göç `plans/Migration20261201090000`, anlık görüntü, seed 3, tüm fikstürler). Ek kutu talebi kendi tablosunda (`mailbox_order`; AI talep yolu örnek alındı, ai-credits'e dokunulmadı): hak = paket + ödenmiş taleplerin toplamı (en çok 100). Personel rotaları `GET /admin/cp/mailbox-orders`, `POST …/:id/paid|cancel` (sahip, step-up, denetim). Aylık faturaya bağlanması yok (kalan).
- Modül `mailbox` (göç `Migration20261201090100`: `mailbox_domain`, `mailbox_account` (adres; şifre ve kişi adı yok), `mailbox_order`); yer ayırma tek işlemde alan adı satırı kilitli (`reserveMailbox`).
- Alan adı = M1 doğrulanmış gönderen alan adı (giden posta SES üzerinden). MX kuralı (`mx.ts`): SES inbound → `mx_forwarding` reddi; M6 `email_forwarding.enabled` açıksa `forwarding_on` reddi (`forwardingEnabled`, tablo yoksa kapalı sayılır); başka sağlayıcı MX'i engellemez (sahibin kararı, panel açıklar).
- Şifre: rota (lib `change.ts`) sahibinkini ya da `generatePassword()` (20 karakter) alır, ana anahtarla mühürler (`secret.ts`), iş akışı yalnız mühürlüyü taşır; üretilen bir kez `password_once` ile döner; log yalnız kod.
- İş akışı `workflows/mailbox/change.ts`: plan → ayır (geri alınır) → sağlayıcı (telafi: alan adı/kutu geri kaldırılır) → yerleş. Askıdaki/kapalı mağaza değiştiremez (`RELAY_SERVES`).
- Kalıcı silme/kurulum kaldırma: yeni adım `remove_mailboxes` (`steps-mailbox.ts`), üst panel adı + uyarı `mailboxes_kept`.

**Yapılanlar**
- Sözleşme ve üst panel (ilk oturum): types `packages/types/src/control-plane/mailbox.ts`, limit anahtarı; üst panel lib, modül, iş akışı, `GET|POST /tenant-api/v1/email/mailboxes`, personel rotaları, teardown adımı.
- Mağaza arka ucu: istemci `apps/backend/src/lib/control-plane/mailboxes.ts` (imzalı GET/POST, 35 sn, yönlendirme yok, cevap 64 KB ile sınırlı, `read-capped.ts`; zayıf şifre ve geçersiz gövde imzalanmadan reddedilir; şifre hiçbir logda yok), rota `GET|POST /admin/messaging/mailboxes` (`api/admin/messaging/mailboxes`, `Cache-Control: no-store`, denetimde yalnız `action`; `order`'da isteyen oturumdaki kullanıcı, gövdeden alınmaz), rota tablosu `api/http/mailbox-routes.ts` (POST: kullanıcı, kişi başı hız, gövde doğrulama, `requireReauth`: `check` dışındaki her işlem). İzin: yazma yalnız sahip (`OWNER_ONLY`), okuma sahip+yönetici (`PRIVATE`), destek oturumuna kapalı, operasyon kararı `false`. Hata metinleri `mailbox.*` tr/en.
- Panel: Ayarlar > Bildirimler > E-posta sekmesinde **Kurumsal e-posta** kartı (`apps/panel/src/features/mailboxes`): kapalıyken engel (gönderen doğrulanmadı, yönlendirme açık) ya da sahibe "Aç"; açıkken MX durumu + DNS kayıtları (kopyala) + Doğrula, hak/kullanım, kutular (adres, durum, doluluk çubuğu), ekle (kalan hak), şifre sıfırla, bir kez gösterilen şifre penceresi, sil ve kapat (onaylı, kırmızı), web postası düğmesi, ek kutu talebi (adet, aylık toplam) ve bekleyen talep. Yönetici yalnız okur. Şifre sorgu önbelleğinde kalmaz (`gcTime: 0`). i18n `mailboxes.*` tr/en.
- Üst panel entegrasyon testi `integration-tests/http/mailboxes.spec.ts` (fake sağlayıcı + `CP_DNS_FAKE` MX; imzasız ret, aç/oluştur/hak sınırı/ayrılmış ad/sil/kapat, üretilen şifre bir kez, yazılan şifre hiç dönmez, MX yönlendirmedeyken ret, gönderen doğrulanmadan ret, sözleşme dışı gövde, ek talep → personel ödendi (step-up, iki kez işaretleme, denetim) → hak artar). `mailShop` yardımcısına `mailboxes` seçeneği. **Yerelde koşulmadı (CI).**
- `infra/mailcow/README.md` (sunucu, etiketli sürüm, API anahtarı, SES relayhost, rspamd giden filtre, kutu ve alan adı saatlik sınırı, başka veri merkezine günlük restic yedeği, izleme), `docs/kvkk-envanter.md` §5 (`mailbox_*` satırı ve Mailcow'daki posta maddesi).
- M6 ile birleşme: `dev` (M6) dala birleştirildi; M6 `planSet` artık kutular açıkken (`mailbox_domain` satırı varken) yönlendirmeyi açmaz (`email_forwarding.mailboxes_on`, 409; kapatmak serbest). Birim testi `email-forwarding/__tests__/manage.unit.spec.ts`.
- Yerelde koşulan birim testleri yeşil: arka uç `mailboxes.unit`, `mailbox-routes.unit`, `messaging-routes.unit`, `email-forwarding.unit`, `permissions.unit`, `messages.unit` (460); üst panel `lib/email-forwarding`, `lib/mailbox`, `env.unit`, `route-allowlist.unit`, `route-table` (298); panel `mailboxes-card.spec`, e-posta yönlendirme kartı, `house-rules.spec` (25). Değişen dosyalarda eslint temiz.

**Kalanlar**
1. ~~`security-reviewer`~~ yapıldı (KRİTİK/YÜKSEK yok); bulgular aşağıda "Güvenlik incelemesi" altında kapatıldı.
2. Ek kutunun aylık faturaya bağlanması (`mailbox_order` ödenince `charge`/abonelik satırı); bugün yalnız hak artar.
3. Personel ekranı: üst panel arayüzünde ek kutu talepleri listesi ve ödendi/iptal düğmeleri (rotalar hazır), kötüye kullanılan kutuyu askıya alma düğmesi (`setActive(false)` sağlayıcıda hazır).
4. Takma ad (alias) ve kutu başına kota değiştirme panelde yok (sağlayıcı arayüzünde `addAlias` var).
5. ~~Yarış (kutular ve yönlendirme aynı anda açılırsa)~~ kapatıldı: ortak danışma kilidi (D6).
6. VDS kurulumu, pilot ölçümü (kapasite, §10) ve README'deki sürüm/geri yükleme tablolarının doldurulması.
7. ~~Ödenmiş bir ek kutu talebi iptal edilince hak düşer ama hakkın üstünde kalan kutular bugün kendiliğinden kapanmaz.~~ Yapıldı (aşağıda "M7 takip"); sahibe önceden uyarı + süre verilmedi, askı hemen olur (kalan).
8. ~~İki askıyı ayırmak için ayrı durum ya da alan gerekir.~~ Yapıldı: `suspended_reason` (aşağıda "M7 takip").

**M7 takip (2026-11-30, dal `oguzhan/e-posta-takipler`): hak düşünce askı, askı sebebi**
- Göç `mailbox/Migration20261201090300`: `mailbox_account.suspended_reason` (`tenant` | `over_quota` | `staff`, boş olabilir); var olan `suspended` satırlar `tenant` olur.
- Hak uydurma (`lib/mailbox/allowance.ts`, saf): hak = paket + ödenmiş talepler (`quota.ts`). `creating`/`orphan` satırlar yer tutar ve önce sayılır; kalan yerlere en eski kutular sığar. Hakkın üstündekiler silinmez, **en yeniden başlayarak** sağlayıcıda `setActive(false)`, satır `suspended` + `over_quota`. Hak artınca (yeni ödeme) ya da sahip bir kutuyu silince en eski `over_quota` olanlar yeniden açılır. Mağaza hizmet dışıysa hakka giren `over_quota` kutu `tenant` olur (mağazayla açılır); hakkın üstündeki `tenant` kutu `over_quota` olur; `staff` kutuya dokunulmaz.
- `tenant-sync.ts`: önce hak uydurma, sonra durum; mağaza yeniden açılınca yalnız `tenant` sebepliler açılır, askıya alınırken yalnız çalışanlar `tenant` olur. Personelin ödendi/iptal kararından hemen sonra beklenerek çalışır (`syncMailboxesNow`, hata kararı bozmaz; denetim satırında `mailboxes_changed/failed`); 10 dakikalık iş diğer yolları (sahibin silmesi, sağlayıcı hatası) yakalar.
- Görünüm: kutu satırında `suspended_reason` (sözleşmede isteğe bağlı). Panel kartı `over_quota` kutuya "Hak aşıldı, askıda" etiketi ve açıklama satırı gösterir (`mailboxes.status.overQuota`, `mailboxes.overQuotaHint`, tr/en).
- Testler: `lib/mailbox/__tests__/allowance.unit.spec.ts` (7), `review.unit.spec.ts` (hak düşer/artar, yeniden açılışta yalnız `tenant`, hizmet dışıyken bekleme), panel `mailboxes-card.spec.tsx`; entegrasyon `mailboxes.spec.ts`'e iptal → en yeni askıda → yeni ödeme → açık (yerelde koşulmadı).
- Kalan: sahibe iptalden önce uyarı ve süre (bugün iptal anında askı); personelin tek kutuyu askıya alma düğmesi (`staff` sebebi hazır, madde 3).

**Güvenlik incelemesi (2026-11-30, `security-reviewer`; KRİTİK/YÜKSEK yok), kapatılanlar**
- O1 sahipsiz kutu: sağlayıcıda kalan yarım kutu artık satırsız kalmaz. Yarım kalan oluşturma sağlayıcıda silinir, silinemezse satır yeni `orphan` durumunda kalır (göç `Migration20261201090200`; panelde Askıda görünür, sahip silebilir; hakkı tutar). Bayat `creating` ve `orphan` satırlar bir sonraki oluştur/doğrula/kapat işleminde önce sağlayıcıda silinir, sonra satır (`lib/mailbox/leftovers.ts`). `exists`/`weak_password`/`not_found` reddinde sağlayıcıda hiçbir şey silinmez (başkasının kutusu). Kapatma ve kurulum kaldırma sağlayıcının alan adı listesini (`listMailboxes`, Mailcow `get/mailbox/all/<alan adı>`, yalnız o alan adının adresleri süzülür: Mailcow bilmediği alan adında tüm kutuları döndürür) esas alır. Sağlayıcı adımı `workflows/mailbox/provider-step.ts`'e taşındı.
- O2 askıdaki mağazanın kutuları: mağaza askıya alınınca/kapanırken/kapanınca kutular sağlayıcıda `setActive(false)` (posta gelmeye devam eder), satır `suspended`; yeniden hizmet alınca geri açılır (`lib/mailbox/tenant-sync.ts`). Personelin askı/devam/yeniden aç ve kapat hamlelerinden hemen sonra çağrılır (`status-move.ts`, `closure.ts`), diğer yollar (fatura, terminal, başarısız çağrı) için 10 dakikalık iş `jobs/mailbox-tenant-sync.ts`.
- D1 `access_denied` artık `rejected` (silme bitti sayılmaz).
- D2 sahip şifresi imzalanmadan önce arka uçta platform kuralından (`passwordProblem`: yaygın, kutu adını içeren) ve sızıntı listesinden (HIBP, `newPasswordProblem`) geçer; `weak_password`, tr/en metin ve panel ipucu güncellendi.
- D3 kilitli satır yoksa (`FOR UPDATE` boş) `not_enabled`.
- D4 Mailcow çağrısı 10 sn, mağaza tarafı 35 sn.
- D5 Mailcow cevabı 256 KB ile sınırlı okunur (`lib/mailbox/read-capped.ts`).
- D6 kutuları açma ve yönlendirmeyi açma tenant başına `pg_advisory_xact_lock(hashtext('mail-domain:<tenant>'))` ile sıraya girer (`lib/mailbox/lock.ts`).
- BİLGİ: `MAILCOW_WEBMAIL_URL` yalnız https; kurulum kaldırmadaki liste çağrıları `take: MAILBOX_HARD_MAX + 50`; panelde şifre taşıyan pencere kapanınca ve işlem bitince `change.reset()`; ödenmiş talep iptali kalanlarda (madde 7).
- Testler: üst panel `lib/mailbox` (`mailcow.unit`, `review.unit`, sözleşme, plan, değişiklik) ve `lib/email-forwarding` 119 yeşil; arka uç `mailbox-routes.unit`, `mailboxes.unit`, hata metinleri 101 yeşil; panel `mailboxes-card.spec` + `house-rules.spec` 17 yeşil; eslint temiz. Entegrasyon `integration-tests/http/mailboxes-review.spec.ts` (O1, O2, D3) yazıldı, yerelde koşulmadı (CI).

### HTML bloğu durumu (2026-12-01, dal `oguzhan/eposta-html-blogu`): uygulandı, PR açık
- Gelişmiş blok `{kind:"html", code}` (en çok 20 KB). Yalnız pazarlama e-postasında; işlem gövdesi reddeder (`email_design.html_block_transactional`). Ayar `email_design.allow_html_block` (varsayılan kapalı): panelde Marka ayarları > Gelişmiş; kapalıyken "Blok ekle" listesinde görünmez ve kampanya kaydı reddeder (`email_design.html_block_disabled`); önceden kaydedilmiş blok yine çizilir.
- Temizleme: mevcut DOMPurify + jsdom (yeni paket yok), izin listesi (`lib/email-design/html-clean.ts`, satır içi CSS `html-css.ts`). Kayıtta (şema dönüşümü, saklanan kod temizdir) ve çizimde (`resolve.ts`) yeniden. Silinen: script, style sayfası, iframe, object, embed, form/alanlar, meta, base, link, svg/math, tüm `on*`; bağlantı yalnız https ya da mağaza yolu (belirteçsiz), görsel yalnız https ya da `data:image/png|jpeg|gif|webp`. Bağlantılar düğme gibi `link()` (mutlak + utm) ve gönderimde tıklama yönlendirmesinden geçer; Gmail kesme ölçüsü bloğu sayar. jsdom yalnız blok ilk kullanıldığında yüklenir (`html.ts`); 20 KB sınırı ayrıştırmadan önce. `{ad}` HTML metninde dolar; belirteç denetimi HTML'i okumaz.
- Güvenlik incelemesi sonrası (2026-12-01): HTML içindeki https görseller de görsel bloğu gibi yalnız medya kütüphanesinden (`assertHtmlImages`, `email_design.html_image_unknown`; satır içi raster kalır); e-posta başına en çok 2 HTML bloğu ve toplam 40 KB, blok başına en çok 64 iç içe öğe: hepsi ayrıştırmadan önce (`html_too_deep`, `too_many_html_blocks`, `html_total_too_large`); gizleyen CSS atılır (negatif margin, `display:none`, opaklık < 0.2, 8px altı yazı, sıfır yükseklik + `overflow:hidden`); href/src URL ayrıştırıcısının yazdığı biçimde (ham `<`/`>` kalmaz); temizlenmiş blok bir şablon olarak önbellekte (son 32), önizleme kaydın temizlediği kodu yeniden ayrıştırmaz. Bağlantılar ölçüm açıkken tıklama yönlendirmesinden geçer (M5 `measureHtml`, testli).
- Testler: `lib/email-design/__tests__/html-block.unit.spec.ts`, `html-limits.unit.spec.ts`, `workflows/email-design/__tests__/html-gate.unit.spec.ts`; panel `design-editor.spec.tsx` (ayara göre görünürlük).

### Kanvas editörü durumu (2026-12-01, dal `oguzhan/eposta-kanvas`): uygulandı, PR açık
- Blok editörü kanvas oldu (Shopify Email / Klaviyo gibi): ortada e-postanın kendisi sunucunun çizdiği hâliyle (600 px, sığacak kadar küçülür; masaüstü/telefon), solda blok paleti (sürükle ya da tıkla, seçilinin altına ekler), sağda seçili bloğun ayarları; seçim yokken ipucu ve Marka ayarları. "Tam ekran" aynı editörü tüm ekrana açar (konu, ekran seçimi, Kaydet, Kapat; Escape önce seçimi bırakır). Eski blok listesi ve sağ sütundaki küçük önizleme kartı kaldırıldı; düz metin editörü aynı.
- Yaklaşım: önizleme rotaları (`POST /admin/bulk-messages/:id/render`, `…/customer-messages/:name/render`) `withBlockMarks` içinde çizer (`lib/email-design/marks.ts`, AsyncLocalStorage): her bloğun `mj-section`'larına `qtb-<id>` sınıfı, hiçbir şey çizmeyen blok (boş metin, ürünü kalkmış liste) için işaretli boş şerit (`qte`). Gönderim işaret taşımaz (test). Panel HTML'i `sandbox="allow-same-origin"` (betik yok) iframe'de gösterir, işaretli bölümlerin yerini ölçer, üstüne tıklanan katmanı koyar; iframe işaretçi almaz, hiçbir bağlantı açılmaz. Yeni çizim ikinci gizli iframe'de yüklenip yer değiştirir (yanıp sönme yok). Yarım blok (başlıksız başlık) istekte aynı id'li boşluğa çevrilir (`previewDesign`): çizim beklemez. Çizim yoksa ya da işaretsizse bloklar düz kartlar olarak durur.
- Etkileşim: üzerine gelince ad + araç çubuğu (tutamak, yukarı/aşağı, çoğalt, sil; alt bilgi ve sistem blokları kilit); sürükle-bırakta çizgi; klavye: oklar seçimi gezdirir, Alt+ok taşır, Delete siler (bildirimde "Geri al"), Escape bırakır. Kampanyada içerik sekmesi tasarım e-postasında sayfanın tam genişliğini alır.
- Kanal seçimindeki "E-posta" etiketi tek satır.
- Kalanlar: önizleme bayt sayısı işaret sınıfları kadar (blok başına ~50 bayt) fazla gösterir; işlem düzeni penceresinde (FormDialog) Escape seçimi bırakmak yerine pencereye gider; dokunmatik sürükleme yok (oklarla taşınır).

**Güvenlik notları:** M1, M2, M6 ve M7 güvenlik dokunur (anahtar, kredi, gelen posta, kutu şifresi): birleşmeden önce `security-reviewer`. Hiçbir dilim vitrine dokunmaz; **vitrin çıktısı, SEO ve Türkçe adresler etkilenmez.** E-posta içindeki ürün bağlantıları bugünkü kanonik adresleri kullanır (utm toplu, adr/0050).

## 10. Açık sorular
- Kademeli kotanın basamakları (ilk hafta kaç/gün) M1'de sandbox ölçümüyle belirlenir.
- Titan ve OpenSRS fiyatı yayımlanmıyor; teklif gelince §7 güncellenir.
- VDS kapasitesi (~300–1000 kutu) doğrulanmadı; M7 pilotunda ölçülür.

## 11. Kaynaklar
- SES tenant: https://docs.aws.amazon.com/ses/latest/dg/tenants.html
- SES kotaları: https://docs.aws.amazon.com/general/latest/gr/ses.html
- SES fiyatı: https://aws.amazon.com/ses/pricing/
- SES canlı erişim SSS: https://repost.aws/knowledge-center/ses-production-access-request-faq
- Shopify Email fiyatı: https://help.shopify.com/manual/promoting-marketing/create-marketing/shopify-email/shopify-email-cost
- Shopify ve SendGrid: https://customers.twilio.com/en-us/shopify-2
- ikas e-posta: https://ikas.com/tr/ikas-e-posta
- Titan ortaklık ve API: https://titan.email/partners , https://apidocs.titan.email/
- İlgili ADR'ler: adr/0036 (bildirim altyapısı), adr/0038 (pazarlama ve ölçüm, İYS), adr/0050 (toplu kampanya), adr/0066 (biçim sözleşmesi), adr/0085 (kredi defteri), adr/0089 (dil başına satır), adr/0090 (bu plan).

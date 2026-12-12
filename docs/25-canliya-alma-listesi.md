# Canlıya alma listesi: My L'arte (ilk mağaza), F16

> Güncel: 2026-12-03. Bu belgede yalnız kalan işler durur; biten iş listeden silinir, geçmişi PR'larda ve `progress/<kişi>.md`'dedir.
> Durum: canlı yığının kodu `dev`'de (imajlar, üst panelden Docker kurulumu, mağaza başına Redis ve depo kimliği, PgBouncer, nginx, adres yapısı, `__Host-` çerezler, giriş kilidi, zamanlanmış yedek, yükseltme ve imaja geri dönüş). Kalanlar: sahibin kararları ve sunucu işleri, birkaç kod işi, gerçek sağlayıcı denemeleri.

**Kararlaşmış çerçeve (açık soru değil):**
- İlk açılış mevcut sunucuda (16 GB / 4 çekirdek, boş ~8 GB), ilk müşteri için; büyük sunucuya taşınma sonra (`docs/runbooks/sunucu-tasima.md`). Mağaza tek ortak süreçte (`shared`).
- Kurulum Docker ile, üst panelin kendi provisioner'ından (`infra/docker/README.md`, `docs/runbooks/docker-kurulum-akisi.md`). Elle kurulum ya da Coolify yok.
- Adresler (adr/0091 eki 2026-12-02): mağaza paneli `<mağaza-kodu>.<platform>`, üst panel `cp.<platform>` (Cloudflare Access arkasında), depo `files.<platform>`, yönlendirme sayfası `panel.<platform>`, yedek vitrin `<kod>.<vitrin-alan-adı>` ya da ara durumda `<kod>-vitrin.<platform>`. My L'arte'nin vitrini kendi alan adında (`mylarte.com`).
- `<platform>` henüz seçilmedi ve en son verilecek; vitrin alan adı da açık. İkisi yalnız yapılandırma değeridir (`QT_DOMAIN`/`PLATFORM_DOMAIN`, `QT_STOREFRONT_DOMAIN`/`STOREFRONT_DOMAIN`).
- Cloudflare önde kalır. E-posta kendi SMTP'mizden (Resend yok). Kargo Aras ve Yurtiçi'yle doğrudan; fatura BirFatura'yla, Paraşüt canlıdan sonra. Google yorumları ve İşletme Profili kaldırıldı.
- Quant Dijital kurulmadı, avukat ve KVKK danışmanı yok: yasal metinler taslak işaretiyle kalır.
- Yedek vitrin adlarında Meta pikseli yüklenmez, GA4 çerezi host'ta kalır (2026-12-03).

İşaretler: ⛔ canlıya çıkışı durdurur · ⚠ yapılmalı, açılışı durdurmaz · "doğrulanmadı" depoda kanıtı bulunamadı demektir.

---

## 1. Sahibin yapacakları

### 1.1 Kararlar
- [x] Platform alan adı: **`qticaret.net`** (sahip kararı 2026-12-11). Üst panel `cp.qticaret.net`, mağazalar `<mağaza>.qticaret.net`; mağaza uygulamasının giriş kapısı (`VITE_APP_ENTRY_URL`) `https://cp.qticaret.net`. Joker DNS, platform sertifikası ve test sunucusunun adı buna bağlı.
- [ ] ⛔ `mylarte.com` `www`'lu mu, `www`'suz mu (eski siteyle aynı olmalı; `canonical_host`).
- [ ] ⛔ Yasal metinler avukatsız taslakla mı yayımlanır, yoksa eski metinler mi uyarlanır (`docs/gecis/mylarte/eski-yasal-metinler/`).
- [ ] ⛔ Kesimde hangi taşıyıcı: Aras, Yurtiçi ya da BirFatura kargo modu.
- [ ] ⛔ Yedeğin ikinci kopyasının yeri, Türkiye'de (S3, bulut sürücü ya da ofisteki disk).
- [ ] ⛔ Kesim tarihi ve eski sitede sipariş dondurma saati.
- [ ] ⛔ Backend imajındaki düzeltmesiz CRITICAL bulgular için kabul kararı (§2.3).
- [ ] ⚠ Vitrin alan adı: ilk dış mağazadan önce. My L'arte kendi alan adıyla açıldığı için onu durdurmaz.
- [ ] ⚠ Kaynak sunucu yalnız Cloudflare aralıklarına mı açılsın (`infra/nginx/README.md`): yalnız bütün özel alan adları Cloudflare arkasındaysa olur.
- [ ] ⚠ Dış pentest canlıdan önce mi, sonra mı (bütçe).

### 1.2 Sunucuda yalnız sahibin yapabilecekleri (sudo)
- [ ] ⛔ Docker Engine ve compose eklentisi kurulur (sunucuda Docker yok).
- [ ] ⛔ `infra/docker/README.md` "Canlı sunucu: kurulum": `/etc/qticaret`, servis şifreleri (`init-secrets.sh`), `compose.env`, `control-plane.env` (0600), güvenlik duvarı birimi `qt-docker-user` (Docker'dan önce), yığının açılması.
- [ ] ⛔ UFW: dışarıya yalnız 80, 443 ve SSH. Sunucudaki Postgres, Redis ve kapsayıcı portları dışarıya kapalı kalır. 110 ve 143'ün kapatılması önerilmişti.
- [ ] ⛔ `age` anahtar çifti çevrimdışı bir makinede, en az iki alıcıyla (`docs/runbooks/yedek-ve-geri-yukleme.md`). Sunucuya yalnız `recipients.txt` girer; üst panelde `CP_ESCROW_RECIPIENTS`.
- [ ] ⛔ Yedek zamanlayıcısı etkinleştirilir (`infra/backup/systemd/qt-backup.timer`, `backup.env`).
- [ ] ⛔ Sertifikalar: platform için joker (`<platform>`, `*.<platform>`), `mylarte.com` için Cloudflare kaynak sertifikası ya da HTTP-01 (`infra/nginx/README.md`).
- [ ] ⛔ Cloudflare Access `cp.<platform>` önünde. SES açılınca `/hooks/ses` ve `/hooks/ses-inbound` için atlama kuralı gerekir.
- [ ] ⛔ Resend teslim raporları (adr/0036 Ek 2026-12-11): Cloudflare Access'te `cp.<platform>/hooks/resend` için atlama (Bypass) kuralı; Resend'de tek webhook `https://cp.<platform>/hooks/resend` (`email.bounced`, `email.complained`), sırrı `control-plane.env`'e `RESEND_WEBHOOK_SECRET`; eski mağaza webhook'ları Resend'den silinir, mağazaların ortak ortam dosyasından `RESEND_WEBHOOK_SECRET` kalkar. Mağazaların ortamında `TENANT_ID` ve `CONTROL_PLANE_PUBLIC_KEYS` olmalı.
- [ ] ⛔ Personel uygulaması açılınca (adr/0094 Ek 2026-12-11, tek adımlı giriş Ek 2026-12-11b): Cloudflare Access'te `cp.<platform>/public/app-entry/*` için atlama (Bypass) kuralı (önek değil tam yol girildiyse `/public/app-entry/sign-in`; eski `/code` ve `/shops` yolları kalktı); tek adımlı giriş için her mağazada `api_base_url` dolu ve `CP_TENANT_API_HOSTS` izin listesinde, üst panelin etkin imza anahtarı mağazaların `CONTROL_PLANE_PUBLIC_KEYS`'inde olmalı (plan push'la aynı koşul); `APP_REVIEW_*` değişkenleri artık okunmaz, silinebilir; üst panelin `control-plane.env`'ine `STAFF_APP_ORIGINS=capacitor://localhost,https://localhost` (boşken kapı 404, mağazalara değer gitmez). nginx bu yolu kendisi açar (`20-control-plane.conf.template`, yalnız POST ve OPTIONS). **Bu değişken, uygulama yolunun iş kanıtı önlemleri (`fix(backend): harden the staff-app PoW fallback`, docs/04 §Kimlik doğrulama) `dev`'e ve canlıya girmeden canlıda tanımlanmaz:** tanımlıyken her betik uygulama kökenini yazıp personel girişinde Turnstile yerine iş kanıtı alır. Herkese açık yayından önce App Attest / Play Integrity.
- [ ] ⛔ Cloudflare arkasında mağazaların ortamında `TRUST_CF_CONNECTING_IP=on`: yoksa istemcinin adres kovası Cloudflare'in uç adresi olur; Turnstile yedeğinin adrese bağlı kanıtları (uygulama girişi dahil) rastgele düşer, adres başına sayaçlar da uç adresini sayar.
- [ ] ⚠ Üst panel telefonda (PWA ve push, adr/0094 Ek 2026-12-11): `cp-allow.conf` IP listesi mobil ağdaki telefonu dışarıda bırakır, bildirime dokununca panel açılmaz. Karar: Access personel kimliğiyle açılır ya da personel VPN'le gelir. IP listesini Cloudflare aralıklarına açmak tek başına **yetmez** (kendi Cloudflare hesabı olan herkes Access'i atlayıp aynı aralıklardan gelir); Access yolunda biri zorunlu: Cloudflare Tunnel (`cloudflared`, içeriye port yok, `cp-allow.conf` kapalı kalır; önerilen), `Cf-Access-Jwt-Assertion` doğrulaması (ekip JWKS, `aud`, `iss`; nginx `auth_request` ya da üst panel ara katmanı) ya da bölgeye özel sertifikalı Authenticated Origin Pulls (adr/0094 Ek 2026-12-11 §6). Access arkasında manifest, ikonlar ve `sw.js`'in kurulumu ve service worker yenilemesi gerçek telefonda denenir; sunucunun push servislerine (FCM, Apple, Mozilla, Windows) çıkışı doğrulanır; `CP_PUSH_VAPID_*` çifti üretilip üst panel ortamına girilir. doğrulanmadı.

### 1.3 Hesaplar ve erişimler (sohbete yazılmaz; doğrudan sunucuya ya da panele girilir)
- Cloudflare: DNS, Turnstile widget'ı (panel ve vitrin adları için), Access.
- PayTR mağaza paneli: test modu ve bildirim adresi alanı.
- BirFatura test hesabı (sahipte var).
- Aras API kullanıcısı ve test kullanıcısı; Yurtiçi canlı kullanıcısı bölge müdürlüğünden.
- Netgsm hesabı, SMS başlığı, İYS marka kodu.
- SMTP: üst panelin gönderen hesabı ve mağazanın posta kutusu (ör. `bildirim@mylarte.com`); DNS'te SPF, DKIM, DMARC; sunucunun PTR kaydı.
- GA4 ölçüm kimliği ve Measurement Protocol sırrı; Meta piksel no ve CAPI erişim anahtarı.
- Google: Search Console ve Merchant Center mülkü; platformun Google Cloud projesi (şirket yokken sahibin hesabıyla "Testing" kipinde).
- `age` anahtarlarını tutacak iki kişi ya da yer; veri ihlali rol tablosu için isim ve telefonlar.

### 1.4 My L'arte'den gelecek veriler
- Güncel WordPress dışa aktarması, WooCommerce müşteri CSV'si, Search Console son 3 ay CSV'si (kesimden 1–2 hafta önce yeniden).
- Künye: unvan, VKN, MERSİS, adres, ETBİS, IBAN. Aras ve Yurtiçi sayfaları için fatura unvanı ve VKN.
- Kargo ücreti kuralının teyidi (eski sitede ₺150, ₺1.500 üzeri ücretsiz).

### 1.5 Hukuk ve mali (docs/12)

| Kalem | Kimin | Durum | Canlıya |
|---|---|---|---|
| Mesafeli satış, ön bilgilendirme, KVKK aydınlatma, çerez, üyelik, iade, kargo metinleri | Mağaza | Taslaklar hazır (`lib/legal/starters`), avukat kontrolü yok | ⛔ Yayında olmalı (§1.1 kararı) |
| e-Arşiv ve e-Fatura | Mağaza + BirFatura | Gerçek BirFatura hiç çağrılmadı | ⛔ §3 adım 5 |
| Aydınlatmada yurt dışı aktarım (Cloudflare, yapay zekâ servisleri) | Mağaza | Taslağa yazılmalı (adr/0003, adr/0071) | ⚠ |
| BirFatura veri işleme sözleşmesi ve "veri Türkiye'de" yazılı teyidi | Mağaza + BirFatura | Açık (docs/12) | ⚠ |
| VERBİS | Mağaza | Değerlendirilmedi | ⚠ Mali müşavire sorulur |
| İYS marka kodu | Mağaza | Bekleniyor | ⚠ Yalnız kampanya iletisi için |
| ETBİS | Mağaza | Kayıt var; alan adı aynı kalırsa güncelleme gerekmez | doğrulanmadı |
| Platform ↔ mağaza SaaS ve veri işleyen sözleşmesi | Platform | Şirket yok | Şirket kurulunca; ilk mağaza sahibin kendisi |

---

## 2. Kod ve altyapı işleri

### 2.1 Altyapı
- [ ] ⛔ Mevcut sunucuda 80 ve 443 aaPanel'in nginx'inde. Compose'daki nginx'in onunla nasıl yan yana çalışacağı yazılmadı (`QT_HTTP_BIND`/`QT_HTTP_PORT` ile iç porta alıp aaPanel'den vekil, ya da ayrı IP). Vekil zinciri değişirse ziyaretçi adresi kuralı (`X-Forwarded-For` tek girdi, `STOREFRONT_TRUSTED_PROXY_HOPS=0`, docs/08 "Ziyaretçi adresi") yeniden denetlenir. doğrulanmadı.
- [ ] ⛔ Depoda mağaza ayrımı gerçek SeaweedFS'te kanıtlanmadı: yazılan anahtarın kimliğin ilkesini taşıması, durdurmada kapanması, kaldırmada silinmesi (docs/08 "canlı denemeyle doğrulanacak").
- [ ] ⛔ Gerçek Cloudflare ve güvenlik duvarı davranışı denenmedi: `CF-Connecting-IP` yalnız Cloudflare aralıklarından, iki ayrı ağdan gelen istekler Redis'te iki ayrı `qt:rl:<ns>:storefront_default:ip:<adres>` anahtarı yazar, sahte `X-Forwarded-For` kovayı değiştirmez, `ip:unknown` görünmez.
- [ ] ⛔ Yeni yönlendirmeyle gerçek giriş denenmedi: `<kod>.<platform>`'da `__Host-` çerezle giriş ve 2FA, `panel.<platform>` yönlendirmesi, vitrinin `/yonetim`'i.
- [ ] ⚠ Özel alan adı Cloudflare for SaaS ile bağlanır (adr/0061 Ek 2026-12-11): üst panel TXT kanıtından sonra custom hostname'i kendisi açar, sertifikayı Cloudflare verir. Kurulum adımları (SSL for SaaS'ı açma, `edge.<platform>` fallback origin, belirteç, Configuration Rule) bir kez elle yapılır; `domains.map` ve `primary.map` satırları bugün hâlâ elle (`nginx -s reload`). Kök alan adı (apex) desteklenmez: `www` kullanılır, kök sağlayıcının yönlendirmesiyle `www`'ye çevrilir.
- [ ] ⚠ Filo yayması (kanarya, dalga, hatada dur) yazılmadı. Tek mağaza yükseltmesi ve önceki imaja dönüş var (#638).
- [ ] ⚠ Anahtar listesini küçülten dağıtımdan önce `credentials:keys status` kapısı otomatik değil, elle koşulur (docs/08).
- [ ] ⚠ İzleme: dışarıdan uptime yoklaması, disk ve RAM uyarısı; `pg-watchdog` `unhealthy` olunca uyarı. GlitchTip ve OTLP kurulmadı (ilk hafta loglar yeter). Ödeme hata oranı, web kancası hatası, kuyruk birikmesi ve fatura dead-letter için uyarı yok.
- [ ] ⚠ Depoda mağaza başına kota yok; anahtar uzlaştırma işi ve nginx'in `location = /` 403'lerine uyarı sonraki iş (docs/08, `infra/docker/README.md` "Kalan risk").

### 2.2 Uygulama
- [ ] ⚠ **Whisper modelini files'a aynala** (sohbette sesle yazma, Firefox ve Brave): `onnx-community/whisper-small`'un `WHISPER_REVISION` (`36050c46d777d46dc4b5f43f6d90574fc38f8732`, `apps/panel/src/features/chat/dictation/whisper-protocol.ts`) commit'indeki dosyaları `files.<platform>/models/onnx-community/whisper-small/<commit>/` altına koy: `config.json`, `preprocessor_config.json`, `generation_config.json`, `tokenizer_config.json`, `tokenizer.json`, `onnx/encoder_model_quantized.onnx` (sha256 `5b20d769…5139`), `onnx/decoder_model_merged_quantized.onnx` (sha256 `4cae5e20…f00b`); WebGPU yolu için `onnx/encoder_model_fp16.onnx` ve `onnx/decoder_model_merged_q4.onnx` da. Kova herkese okunur, panel kökenlerine (`https://*.<platform>`) GET için CORS açık (files nginx'i CORS yazmaz; SeaweedFS kova CORS'u). Panel `VITE_ASR_MODEL_BASE=https://files.<platform>/models/` ile derlenir (`apps/panel/env.example`). Panel CSP'sinde Hugging Face yok (`40-shop-panel.conf.template`): değişken boş derlenirse Whisper canlıda "Ses modeli indirilemedi" der, tarayıcının kendi tanıması etkilenmez. Aynasız bir deneme ortamı gerekirse `connect-src`'e görülen tam adresler eklenir: `https://huggingface.co https://us.aws.cdn.hf.co` (büyük dosyalar bölgeye göre başka `*.hf.co` adresine yönlenebilir; joker yazılmaz). Modeli değiştirmek: yeni commit, yeni ayna klasörü, sonra sabit. doğrulanmadı.
- [ ] ⚠ Platformun Google bilgileri (`GOOGLE_OAUTH_*`, `CRUX_API_KEY`) ve `SECURITY_CONTACT` Docker mağazasına nasıl verilir: ortak ayar dosyasının izin listesinde yoklar (`apps/control-plane/src/lib/provisioning/docker/shop-env.ts`). doğrulanmadı.
- [ ] ⚠ `INSTANCE_ID` üst panelde üretilmiyor (adr/0092 §10; boşsa `TENANT_ID`'den gelir). Pazaryeri kanalı bağlanmadan önce gerekir.
- [ ] ⚠ SES rölesi ve e-posta yönlendirme canlıda kapalı kalır: AWS canlı erişimi şirket ister (docs/27). O zamana kadar mağaza e-postası panelde kaydedilen SMTP'den, üst panelinki kendi SMTP'sinden gider.

### 2.3 Güvenlik
- [ ] ⛔ Backend imajında son taramada 10 CRITICAL, düzeltmesi yayımlanmamış (Trivy, 2026-12-03: ffmpeg/libav ailesi CVE-2026-135736, libxml2 CVE-2026-6653). Debian düzeltmesi gelince imaj yeniden derlenir; o zamana kadar sahibin kabul kararı (§1.1). Ayrıca cross-spawn (yalnız Windows) 2026-12-13'e kadar süreli yoksayılıyor, o gün yükseltilir (`progress/deniz.md` sıradaki iş 0).
- [ ] ⛔ Denetim kaydı tablosunda çalışan rolün UPDATE ve DELETE hakkı veritabanı düzeyinde kaldırılmadı (docs/04).
- [ ] ⚠ Giriş kilidinin takipleri: tanınan cihaz istisnası ve 2FA kodu kilidi (#672). Engel değil.
- [ ] ⚠ Kenarda arama motoru botlarının ters DNS ile doğrulanması yazılmadı; nginx'in IP başına sınırı onları da sınırlar. doğrulanmadı.
- [ ] ⚠ `security.txt` için `SECURITY_CONTACT`: şirketin alan adı yoksa sahibin adresi.
- [ ] ⚠ Bağımlılık yüksekleri: picomatch ve @graphql-tools düzeltme ya da Medusa yükseltmesi bekliyor. doğrulanmadı.
- [ ] ⚠ Bilinen düşük riskler kabul edildi: müşteri ve sipariş dışa aktarmalarında hız sınırı yok, kupon "ilk sipariş" yarışı. doğrulanmadı.
- [ ] ⚠ Veri ihlali masa başı tatbikatı (F13 KK5, `docs/runbooks/veri-ihlali.md`): sahibin kararı "canlıdan önce".

### 2.4 SEO
- [ ] ⛔ SEO ayarında `canonical_host = mylarte.com` (www kararına göre); öbür biçim 301.
- [ ] ⛔ Eski adres eşlemesi (`docs/runbooks/gecis.md`): eski sitenin `sitemap_index.xml`'i ve Search Console CSV'si okutulur, "Karar bekleyen" adresler 301 ya da 410'a bağlanır, rozet **Kesime hazır** olur.
- [ ] ⛔ Test sunucusu `NODE_ENV=staging` ile indekslenmez. nginx'te basic auth yok; test sunucusu ziyaretçiye Cloudflare Access ile kapatılacaksa `/hooks/*` açık kalmalı (PayTR, BirFatura). Canlıda `SEO_INDEXING` boş.
- [ ] ⛔ `seo-sitemap-refresh` döndükten sonra `robots.txt` ve `sitemap.xml` açılıp bakılır.
- [ ] ⚠ Search Console ve Merchant bağlantısı panelden (platformun Google Cloud projesi gerekir); IndexNow; Akakçe ve Cimri akış adresleri satıcı panellerine girilir.

### 2.5 Performans
- [ ] ⚠ Yerel yük denemesi (2026-12-02): tek mağaza saniyede ~5 sayfa görüntülemesi taşıyor, darboğaz backend'in tek iş parçacığı. Takipler yapılmadı:
  - ürün rafı cevaplarının vitrinde 30–60 sn önbelleğe alınması;
  - vitrin bellek sınırının 384'ten 512 MB'a çıkması (`docker/limits.ts`, rol `web`).
- [ ] ⚠ Canlı sunucuda bellek ve yük ölçümü; adr/0091 §8 tablosu ölçümle düzeltilir.
- [ ] ⚠ Canlıda Lighthouse mobil: LCP ≤ 2,5 sn, INP ≤ 200 ms, CLS ≤ 0,1 (docs/21).
- [ ] ⚠ Yerleşim JS'inin geç yüklenmesi (docs/21 önerisi) yapılmadı.

---

## 3. Test sunucusunda denenecekler (sıralı)

Gerçek sağlayıcı denemeleri herkese açık HTTPS ister (PayTR bildirimi, BirFatura çekmesi, Google dönüşü). Test, ilk açılışın yapılacağı sunucuda staging kipinde koşar. Platform alan adı gelmeden başka bir alan adının alt bölgesi kullanılırsa adr/0091 eki §8 geçerlidir (iki seviyeli adlar, Let's Encrypt DNS-01).

1. **Yığın ve ilk mağaza:** üst panel kurulur, sahibi ve 2FA'sı; My L'arte üst panelden Docker'la kurulur. Davet e-postası üst panelin SMTP'sinden gelir. Mağaza logunda `control_plane.stored_invalid` ya da `tenant_mismatch` yok.
2. **Kenar:** §2.1'deki dört ⛔ deneme (aaPanel ile yan yana nginx, depo ayrımı, Cloudflare ve ziyaretçi adresi, yeni adreslerle giriş).
3. **SMTP:** panelden mağazanın SMTP hesabı kaydedilir, "Deneme e-postası gönder", mail-tester puanı; SPF, DKIM, DMARC ve PTR düzeltilir.
4. **Yurtiçi `YKTEST`** (sözleşmesiz test hesabı): gönderi, etiket, iptal, takip; hata kodları `yurtici.md`'ye. **Aras** test ortamı Aras'tan test kullanıcısıyla.
5. **BirFatura test hesabı:** sipariş çekme, e-Arşiv alanları, PDF bağlantısı, iptal, kargo modu; `birfatura.md` "doğrulanmadı" satırları sırayla kapanır.
6. **PayTR test modu** (My L'arte'nin hesabı): bildirim adresi test mağazasına çevrilir; başarılı ve başarısız ödeme, taksit, iade, uzlaştırma, taksit oranları API'si. Bildirim adresi hesap başına tektir: deneme sırasında eski sitenin bildirimleri durur. Düşük trafik saatinde yapılır, sonra adres geri alınır.
7. **Turnstile, GA4 DebugView, Meta Test Events** gerçek kimliklerle. Meta pikseli yedek vitrin adında yüklenmediği için Meta denemesi mağazanın özel alan adına bağlı bir test adında yapılır.
8. **Taşıma provası:** WordPress kuru çalıştırma ve uygulama, müşteri CSV'si, eski adresler. Hedef: "Kesime hazır".
9. **Yedek ve geri yükleme** gerçek çevrimdışı anahtarla (`docs/runbooks/yedek-ve-geri-yukleme.md`); bir kez yükseltme ve önceki imaja dönüş.
10. **Hafif güvenlik turu:** ZAP (`infra/zap`), SSL Labs (A), securityheaders, `docs/runbooks/kenar-ve-pentest.md` "Öncelikli senaryolar"; `security-reviewer` canlı yapılandırma dosyalarının son hâline bakar.
11. (Sonra) Netgsm test SMS'i; Google Cloud projesi "Testing" kipinde Merchant ve Search Console; kısa k6 ölçümü (`infra/k6`, Store API p95 < 500 ms).

---

## 4. Kesim günü (sıra)

1. T-1 gün: DNS TTL 300 sn. Son yedek ve geri yükleme denemesi. Eski adreslerde "Kesime hazır" rozeti.
2. T-0, 1. saat: eski sitede sipariş ve üyelik dondurulur (bakım duyurusu).
3. Taşıma bir kez daha uygulanır (yalnız yeni kayıtlar gelir); eski adresler yeniden uygulanır.
4. `www.mylarte.com` canlı mağazaya bağlanır: üst panelde alan adı eklenir, müşteri TXT ve `CNAME edge.<platform>` kaydını ekler, alan adı "etkin" olunca `domains.map` ve `primary.map` satırı ve `nginx -s reload`; `mylarte.com` sağlayıcının yönlendirmesiyle `www`'ye çevrilir (adr/0061 Ek 2026-12-11).
5. PayTR panelinde bildirim adresi mağaza panelinin gösterdiği adrese (`https://<kod>.<platform>/hooks/paytr/...`) çevrilir, test modu kapatılır.
6. BirFatura'da sipariş çekme adresi ve token canlı mağazaya göre ayarlanır.
7. DNS yeni sunucuya yöneltilir, sertifika kontrol edilir.
8. Duman testi: ana sayfa, kategori, ürün, arama, sepet; gerçek kartla küçük tutarlı bir sipariş ve iadesi; havaleyle bir sipariş; e-posta ve SMS geliyor mu; panelde sipariş görünüyor mu, BirFatura çekiyor mu, kargo etiketi basılıyor mu.
9. Rastgele 3 eski adres 301 veriyor mu. Panelde "Kesim yapıldı" işaretlenir, Search Console'a site haritası gönderilir.
10. Taşınan müşterilere davetler başlatılır; önce SMTP günlük sınırı ve itibarı kontrol edilir, ilk gün düşük tutulur.

## 5. Geri alma planı

- Eski WordPress sitesi kesim günü kapatılmaz, en az 30 gün açık kalır (`gecis.md` "Geri dönüş").
- Geri dönüş DNS'i eski sunucuya çevirmektir; karar ilk 24 saatte verilir. Yeni sitede alınan siparişler elle aktarılır.
- PayTR bildirim adresi geri dönüşte eski eklentinin adresine alınır.
- Yeni sürümde sorun: üst panelden önceki imaja dönülür (#638); migration'lar geri uyumlu (docs/10). Kesimden hemen önce yedek ve emanet kopyası alınır.
- Sürüm yayma sırası: önce mağazalar, sonra üst panel (adr/0061 C16, C20).

## 6. Canlıdan sonraki kontroller

- İlk 24 saat: loglarda `paytr`, `payment-recovery`, `control_plane.*`, `integration_credentials.kek_*`, `ai.search_fallback reason=address_unknown` (ziyaretçi adresi okunmuyor demektir), `media.video_unavailable`, `staff.sign_in_lockout`.
- İlk hafta: her sabah yeni 404'ler eski adreslere eklenir (30 günlük izleme); Search Console kapsam raporu.
- İlk hafta: ilk gerçek kargo, ilk gerçek fatura (e-Arşiv numarası ve PDF), ilk iade ve iade faturası uçtan uca izlenir.
- Haftalık: yedek dosyası oluştu mu, disk doluluğu, sertifika bitişi.
- Ayda bir: gerçek çevrimdışı anahtarla geri yükleme provası.
- 30. gün: eski sunucuyu kapatma kararı.

---

## 7. Gerçek sağlayıcıda doğrulanmamış entegrasyonlar

**Hesap:** P platformun, M mağazanın (panelden girilir, şifreli saklanır). **Canlıya:** Şart ilk açılış için gerekli, Sonra bekleyebilir.

| Entegrasyon | Hesap | Bugünkü kanıt | Nasıl denenir | Canlıya |
|---|---|---|---|---|
| PayTR (kart, iFrame) | M | Yalnız sahte PayTR, vitrin e2e | Kendi hesabı test modunda (§3 adım 6); `paytr.md` açık listesi | Şart |
| BirFatura | M | Hiç çağrılmadı, sahtesi yok | Test hesabı (§3 adım 5) | Şart |
| Aras Kargo | M | Yalnız sahte | Aras test ortamı + test kullanıcısı | Şart (ya da Yurtiçi) |
| Yurtiçi Kargo | M | Yalnız sahte | Herkese açık `YKTEST` hesabı | Şart (ya da Aras) |
| E-posta: mağazanın SMTP'si | M | Mailpit ve test SMTP'si | Panelde deneme e-postası + mail-tester | Şart |
| E-posta: üst panelin SMTP'si | P | Yalnız testte (#617) | İlk kurulumda davet e-postası | Şart |
| Cloudflare Turnstile | P | Geliştirmede test anahtarları | Gerçek anahtarla giriş, kayıt, iletişim, ödeme | Şart (yoksa açılış durur) |
| GA4 | M | Sahte gtag ve Measurement Protocol | DebugView, `purchase` sunucu olayı | Şart (ölçüm kopmasın) |
| Meta Pixel + CAPI | M | Yalnız sahte | Test Events, tekilleştirme | Şart (reklam varsa) |
| Sızmış şifre denetimi (HIBP) | — | Geliştirmede kapalı | Canlıda kendiliğinden açık; bir kayıt denemesi | Şart (varsayılan) |
| Google Merchant + Search Console + CrUX | P + M | Yalnız sahte | "Testing" kipinde, test kullanıcısı mağaza sahibi | Sonra |
| Google ile giriş (vitrin) | M | Yalnız sahte | Mağazanın kendi OAuth istemcisi | Sonra (eski sitede var) |
| Netgsm SMS, İYS | M | Yalnız sahte | Test SMS'i, başlık onayı | Sonra |
| Ürün akışları (Google, Meta, Akakçe, Cimri) | M | Gerçek panele yüklenmedi | Satıcı panelinin hata raporu | Sonra |
| Kapıda ödeme | M | Sahteyle | Taşıyıcı sözleşmesiyle | Sonra |
| iyzico | M | Sandbox doğrulandı; canlı hesap ve V3 kancası yok | Sandbox, sonra canlı hesap | Sonra (mylarte PayTR kullanıyor) |
| Sürat, PTT | M | Sahte (PTT'ye tek gerçek çağrı) | Sürat'ta test ortamı yok; PTT test servisleri | Sonra |
| DHL eCommerce | P + M | Askıda (#472) | — | Sonra (kapalı kalır) |
| Paraşüt | P + M | Yalnız sahte | Staging firması istenir | Sonra (canlıdan sonra) |
| Trendyol, N11 | M | Sahteyle (#633–#683) | Kanal başına kontrol listesi (`pazaryeri-standardi.md`); Trendyol stage sabit IP ister | Sonra |
| Shopify taşıma | M | Yalnız sahte | Gerçek mağazada salt okunur uygulama | Sonra |
| Yapay zekâ (Gemini görsel, MiniMax, DeepSeek, Qwen, Photoroom canlı, Bria) | M ya da P | Gemini metni ve Photoroom sandbox'ı çalıştı; gerisi yok | Kendi anahtarıyla duman testi (docs/22) | Sonra |
| SES rölesi ve yönlendirme | P | Yalnız sahte | AWS canlı erişimi (şirket gerekir) | Sonra |

# ADR-0091: Canlı mimari, Mağaza No ve panel girişi

- **Durum:** Kabul edildi (2026-11-29, sahip: "bu kararı not al, yarın başlayalım")
- **Tarih:** 2026-11-30
- **İlgili:** adr/0001 (instance-per-tenant, sürüm sabitleme), adr/0003 (hosting, Postgres kümesi, orkestrasyon), adr/0022 §4 (panel backend'le aynı origin'den), adr/0061 (üst panel: kurulum, imzalı plan belgesi, `release`/`tenant_version`, mağaza yedeği), docs/01 (mimari), docs/08 (provisioning, sürüm yayma, yedek), docs/10 (geri uyumlu migration kuralı), docs/25 (canlıya alma listesi)

## Bağlam

- **Ekip ve öncelik:** iki geliştirici. Sahibin üç ölçütü: güvenlik, düşük bakım maliyeti, verimlilik.
- **Medusa tek mağaza ve tek veritabanı varsayar** (adr/0001). Modüllerin sorgularında mağaza süzgeci yoktur; birden çok mağazayı tek veritabanında tutmak çekirdeği değiştirmeyi gerektirir.
- **Bugünkü durum (`dev`, 2026-11-30):**
  - Mağaza = kendi Medusa süreci (`@medusajs/medusa` 2.22.7, exact sabit) + kendi veritabanı. Üst panel yerelde mağazayı `LocalProvisioner` ile kurar (docs/08); üretim provisioner'ı yazılmadı (docs/25 §0).
  - `medusa-config.ts` `workerMode` ayarlamıyor: tek süreç hem API'yi hem 59 zamanlanmış işi koşuyor (docs/25 §0.2). Workflow engine ve event bus Redis'li modüllerle yapılandırılmamış (bellek içi); kilitler ve sürümlü önbellek Redis'te, mağaza ad alanıyla.
  - Panel statik bir derlemedir ve backend'le aynı origin'den sunulur (adr/0022 §4): CORS yok, giriş oturum çereziyle.
  - Geliştirmede her yerel mağazanın paneli ve vitrini kendi portundadır (PR #554).
- **Çözülmesi gereken:** mağaza sahibi paneline hangi adresten girer; canlıda neler mağaza başına, neler ortak; filo nasıl güncellenir; bir sunucu kaç mağaza taşır.

## Karar

### 1. Medusa kalır, çekirdeğe dokunulmaz

Ticaret çekirdeği Medusa'dır. Çekirdek yamalanmaz (CLAUDE.md kural 2), sürüm exact sabittir ve bütün mağazalarda aynıdır.

### 2. Mağaza başına olan, ortak olan

| Mağaza başına | Ortak |
| --- | --- |
| Backend süreci (bütün mağazalarda aynı imaj ve sürüm; canlıda sunucu + işçi, §7) | PostgreSQL sunucusu (mağaza başına ayrı veritabanı ve ayrı rol, adr/0003) |
| Veritabanı ve veritabanı rolü | Redis (mağaza ad alanıyla) |
| Vitrin süreci (şimdilik, §4) | Nesne deposu (mağaza başına önek/bucket) |
| Çalışma sırları (adr/0061 §4.3) | nginx, joker DNS + joker SSL |
| | Tek panel derlemesi (her mağazanın origin'inden sunulur) |
| | Üst panel |

Veri ayrımı sert sınırdır: bir mağazanın süreci başka mağazanın veritabanına bağlanamaz (rol yetkisi), kodda mağaza süzgeci unutulamaz çünkü yoktur. Bedeli bellektir (§8).

### 3. Panel adresleri ve giriş

1. **Her mağazanın paneli kendi origin'inde:** `<mağaza-no>.panel.<platform>`. nginx bu adın kökünden ortak panel derlemesini, `/admin`, `/auth` ve panelin kullandığı diğer backend yollarından o mağazanın backend'ini sunar. Böylece adr/0022 §4 olduğu gibi kalır: aynı origin, CORS yok, bugünkü giriş kodu ve oturum çerezi değişmez. Tarayıcı origin'leri ayırdığı için bir sahibin iki mağazasının oturumları da birbirine karışmaz.
   - Oturum çerezi host'a bağlıdır (`Domain` niteliği yok); `.panel.<platform>` geneline çerez yazılmaz. Kardeş alt alan adlarının hepsi bizim panelimizdir (kullanıcı içeriği yok), yine de `__Host-` önekinin Medusa oturum ayarlarıyla verilebilirliği uygulama işinde doğrulanır (açık soru 4).
2. **Tek giriş kapısı:** `panel.<platform>`. Sahip yalnız Mağaza No'yu yazar ve `<mağaza-no>.panel.<platform>/giris`'e yönlendirilir. E-posta ve şifreyi **mağazanın kendi backend'i** doğrular (bugünkü giriş, 2FA, hız sınırı). Kapı hiçbir kimlik bilgisi almaz, oturum açmaz, mağaza adı ya da sahibi göstermez.
   - Kapının üst panele erişimi yoktur (üst panel internete açık değil, adr/0061 §3.4). Biçimi geçersiz numara kapıda reddedilir; geçerli biçimdeki ama olmayan numara nginx'in "mağaza bulunamadı" sayfasına düşer (nginx'in mağaza haritasını provisioner yazar). Kapıda hız sınırı vardır.
   - Kapı statik bir sayfadır; son kullanılan Mağaza No tarayıcıda hatırlanabilir (kolaylık, sır değil).
3. **Mağaza alan adındaki kısa yol:** `<mağaza-alan-adı>/yonetim` (ör. `mylarte.com/yonetim`) yalnız `<mağaza-no>.panel.<platform>`'a yönlendirir. Mağaza alan adında giriş formu, panel ya da panel çerezi yoktur.
4. **Mağaza No:**
   - Kurulumda üst panelin verdiği kısa, rastgele bir sayı. Sıralı değildir (mağaza sayısını ve açılış sırasını söylemez). Uzunluk ve biçim uygulama işinde kesinleşir (öneri: 6–7 hane, baştaki rakam sıfır değil, kolay okunur).
   - Tekil ve kalıcıdır: değişmez, kapanan mağazanınki yeniden verilmez.
   - İç kimlik `ten_…` ve `slug`'dan ayrıdır. `ten_` kimliği imzalı belgelerde kalır, dışarı gösterilmez; slug görünen addan türer ve değişebilir, adrese bağlanmaz.
   - Sır değildir; kimlik doğrulamanın parçası sayılmaz. Üst panelde, mağaza panelinde (Ayarlar) ve sahip davet e-postasında görünür.

### 4. Vitrin

Şimdilik her mağazanın kendi hafif vitrin süreci vardır (Next.js, mağazanın alan adında). Ortak çok mağazalı vitrin, mağaza sayısı ve ölçülen bellek bunu değerli kıldığında (§9) ayrı ADR ile değerlendirilir. Erteleme nedeni: ortak vitrinde her önbellek anahtarı (Next veri önbelleği, CDN, `revalidateTag`) mağazayı içermek zorundadır; bir anahtarda unutulan mağaza başka mağazanın sayfasını ya da fiyatını gösterir. Bu risk ancak ölçülen bir kazançla alınır.

### 5. Bakım

1. **Toplu ve kademeli güncelleme (üst panelden):** yeni sürüm önce kanarya mağazaya (kendi mağazamız) gider, sonra ~10'luk dalgalarla diğerlerine. Her mağazada sıra: yedek (adr/0061 "sürüm yükseltme ve mağaza yedeği") → migration → yeniden başlatma → sağlık. Bir mağaza başarısız olursa yayma durur, o mağaza önceki imaja döner. Sürüm durumu `release`/`tenant_version`'dadır.
2. **Geri uyumlu migration (expand/contract) kuralı:** her migration, önceki sürümün kodu aynı veritabanında çalışmaya devam edecek biçimde yazılır; kaldırma ve daraltma sonraki sürüme kalır. Kural docs/10 "Veritabanı migration'ları"ndadır. Geri alma bu sayede önceki imaja dönmekten ibarettir.
3. **Medusa yükseltme rutini:** küçük sürüm ve güvenlik yamaları ayda bir (14 günlük `minimumReleaseAge` kuralıyla, adr/0001); büyük sürüm planlı ve ayrı iş. Yükseltmeyi tek kişi yapar, önceden haber verir; birleşince diğeri `pnpm install` çalıştırıp sunucularını yeniden başlatır. Filoya yayma 1. maddedeki gibi.

### 6. Sınırları biz koyarız

Medusa kendiliğinden bellek, CPU ya da bağlantı sınırı koymaz. Her mağaza için: kapsayıcı bellek ve CPU sınırı, Node yığın tavanı (`--max-old-space-size`), `medusa-config`'te veritabanı havuz boyutu, Redis'te `maxmemory`. Değerler §8'dedir ve ölçümle düzeltilir.

### 7. Ölçekleme

1. **Süreç ve çekirdek:** her mağaza backend'i ayrı bir Node sürecidir (tek ana iş parçacığı); işletim sistemi süreçleri çekirdeklere dağıtır. Çekirdek sayısı tek mağazanın hızını değil, aynı anda kaç mağazanın rahat çalışacağını belirler.
2. **F16'ya baştan girenler:**
   - **Sunucu / işçi ayrımı** (`workerMode: server` ve `worker`, docs/01): 59 zamanlanmış iş istek sürecinde koşmaz. Bir mağazanın birden fazla sunucu kopyası ancak bundan sonra mümkündür.
   - **Ortak durum Redis'te:** workflow engine ve event bus Medusa'nın Redis'li modüllerine geçer (bugün bellek içi); uzun workflow'lar ve olaylar süreçler arasında paylaşılır, yeniden başlatmada kaybolmaz. Modül adları ve ayarları uygulama işinde Context7 ile doğrulanır.
   - **PgBouncer, işlem (transaction) kipinde,** tek PostgreSQL'in önünde. Mağaza rolüne `CONNECTION LIMIT`; rol düzeyinde `statement_timeout` ve `idle_in_transaction_session_timeout`. Migration'lar PgBouncer'ı atlayıp doğrudan bağlanır.
   - **Açık iş (denetlenmedi):** işlem kipi oturuma bağlı özellikleri bozar (oturum düzeyi advisory lock, `SET`, `LISTEN/NOTIFY`, işlem dışı hazır sorgu). Medusa'nın ve kendi kodumuzun bunlardan hangisini kullandığı F16'nın ilk işlerinde denetlenir; uyumsuz bir kullanım çıkarsa o yol doğrudan bağlantıya ya da oturum kipli ayrı bir havuza alınır.
3. **Havuz nasıl düşünülür:** bir bağlantı bir ziyaretçi değildir; istek bağlantıyı yalnız sorgu süresince tutar. Havuz doluysa istek sırada bekler (bekleme zaman aşımına kadar), hata vermez. Sınırların amacı bir mağazanın diğerlerini aç bırakmamasıdır. Büyük mağazanın sınırı pakete göre üst panelden yükseltilir.

### 8. İlk sunucu taslağı

> **Bu tablodaki her rakam TAHMİNDİR; hiçbiri ölçülmedi.** F16'nın ilk işi ölçümdür: test sunucusunda bir mağaza üretim kipinde çalıştırılır, boşta ve yük altında bellek ve bağlantı sayısı ölçülür, bu tablo ölçümle düzeltilir. Ölçülmeden bu rakamlarla mağaza sayısı sözü verilmez.

Varsayım: 16 GB RAM, 4 çekirdek, 10 mağaza.

| Bileşen | Bellek (tahmin) | Not (tahmin) |
| --- | --- | --- |
| İşletim sistemi + nginx | 1,2 GB | |
| PostgreSQL | 3,5 GB | `shared_buffers` 2 GB, `max_connections` 120 |
| Redis | 0,4 GB | `maxmemory` ile sınırlı |
| Üst panel | 0,5 GB | |
| Mağaza backend'leri | 10 × 550 MB = 5,5 GB | backend başına CPU tavanı ~1,5 çekirdek |
| Mağaza vitrinleri | 10 × 250 MB = 2,5 GB | |
| Yedek pay | ~2,3 GB | |

| Bağlantı ayarı (mağaza başına, tahmin) | Değer |
| --- | --- |
| PgBouncer gerçek bağlantı | 8 (+2 yedek) |
| Uygulama havuzu | en çok 10, en az 0 |
| Rol `CONNECTION LIMIT` | 12 |
| Sırada bekleme | 15 sn |
| `statement_timeout` | 30 sn |
| `idle_in_transaction_session_timeout` | 60 sn |

Yedekler ve ağır işler (dönüştürme dışındaki toplu işler) gece koşar. 10 × 1,5 çekirdek tavan 4 çekirdeği aşar: tavan tek mağazanın makineyi doldurmasını önler, mağazaların aynı anda yoğun olmadığı varsayımına dayanır (ölçülecek).

### 9. Büyüme eşikleri (tahmin, ölçümle düzeltilir)

| Mağaza sayısı | Ne yapılır |
| --- | --- |
| 10–12 | §8'deki tek sunucu |
| 12–25 | 32 GB / 8 çekirdeğe büyütme ya da ortak vitrin (§4, ayrı ADR) |
| 25+ | ayrı veritabanı sunucusu + ikinci uygulama sunucusu; üst panel mağazanın "hangi sunucuda" olduğunu öğrenir |
| Çok büyük tek mağaza | o mağazaya birden çok backend kopyası (premium paket; §7.2 ayrımı şart) |

### 10. İş sırası

1. Bu ADR.
2. Mağaza No (üst panelde üretim, mağazaya teslim, panelde ve davette gösterim) ve `panel.<platform>` giriş kapısı.
3. F16: ölçüm (§8) → Docker provisioner, sunucu/işçi ayrımı, Redis'te ortak durum, PgBouncer, nginx yönlendirmesi (mağaza haritası), joker DNS + SSL, zamanlanmış yedekler.
4. Üst panelde toplu ve kademeli güncelleme (§5.1).
5. Canlıda bellek ölçümü; ortak vitrin ve uyku kipi (boşta mağazayı durdurma) kararı ondan sonra.

Destek talepleri (sahip, 2026-11-29) ayrı iştir, bu sıraya bağlı değildir.

## Gerekçe

- **Güvenlik:** veri ayrımı veritabanı ve rol düzeyindedir; bir mağazadaki hata ya da sızma başka mağazanın verisine uzanmaz. Panel oturumları tarayıcının origin ayrımıyla birbirinden ve vitrinden ayrıdır.
- **Bakım maliyeti:** tek imaj, tek sürüm, tek panel derlemesi; çekirdek yaması yok, Medusa yükseltmesi olağan bir paket güncellemesi. Çok mağazalılık kodda değil, dağıtımdadır.
- **Verimlilik:** pahalı olan (PostgreSQL, Redis, depo, nginx, sertifika) paylaşılır; mağaza başına yalnız süreç belleği ödenir. Bu bedel ölçülür ve eşiklerle (§9) yönetilir.

## Reddedilen seçenekler

| Seçenek | Neden reddedildi |
| --- | --- |
| Bütün mağazalar için tek backend | Medusa tek mağaza/tek veritabanı varsayar; her sorguya mağaza süzgeci çekirdek yaması demektir. Tek unutulan süzgeç mağazalar arası veri sızıntısıdır (KVKK). Bir mağazanın yükü hepsini etkiler. |
| Ticaret çekirdeğini kendimiz yazmak | İki kişilik ekip için ödeme, sipariş, stok, iade ve vergi olgunluğunu yeniden üretmek yıllar alır; bakımı da bizde kalır. |
| Merkezi kimlik sistemi (tek kullanıcı veritabanı, SSO) | Yeni ve kritik bir servis, bütün mağazalar için tek hedef; mağazanın yöneticileri mağaza veritabanının dışına taşınır. Giriş, 2FA, roller ve yeniden doğrulama zaten her mağazada çalışıyor (adr/0040); Mağaza No ile yönlendirme yeterli. |
| Panel mağazanın alan adında (`mylarte.com/yonetim` ya da `panel.mylarte.com`) | Panel, üçüncü taraf betikler (analitik, piksel) ve tema içeriği taşıyan vitrinle aynı site olur: çerez ve XSS etki alanı genişler, `SameSite` koruması zayıflar. Her özel alan adı için panel sertifikası ve nginx kuralı gerekir; alan adı bağlanmadan panel çalışmaz. Kısa yol olarak yönlendirme kalır (§3.3). |
| Her şey tek panel origin'inde, mağaza seçimi belirteçle | Bütün mağazaların oturumları ve tarayıcı depolaması aynı origin'de durur; bir hata bütün mağazaları etkiler. Panel bugün tek backend varsayar; çok mağazalı oturuma çevirmek ve CORS açmak gerekir. Origin ayrımının güvenliğini bedavaya almak varken kodla yeniden yazmak olur. |

## Sonuçlar

- adr/0001 geçerli kalır; bu ADR onun canlıdaki biçimini çizer. adr/0003'ün "Docker + Coolify benzeri" orkestrasyonu üst panelin Docker provisioner'ı olarak somutlaşır (ayrı araç kurulmaz).
- docs/25'teki `panel.mylarte.com` önerisinin yerini §3 alır; mağaza alan adında panel yoktur.
- docs/01 genel görünüm şeması (mağaza başına "Admin") bu ADR'ye göre güncellenmeli: tek panel derlemesi, mağaza origin'inden.
- docs/10'a geri uyumlu migration kuralı eklendi; filo yayması bu kurala dayanır.
- Üst panel modeline Mağaza No alanı ve nginx mağaza haritası (provisioner yazar) eklenir; davet e-postası ve panelin Ayarlar ekranı Mağaza No'yu gösterir.
- §8 ve §9 tahmindir; ölçümden sonra bu ADR'ye ek olarak düzeltilir.
- Olumsuz: mağaza başına süreç belleği; çok sayıda küçük mağazada sunucu maliyeti ortak vitrin ve uyku kipi gelene kadar doğrusal artar.

## Açık sorular

1. **Platform alan adı:** `<platform>` ne olacak (ör. `quantticaret.com`)? Joker DNS ve joker SSL bunun üzerine kurulur. Sahipten beklenir.
2. **Sunucu kararı:** ayrı VPS mi, mevcut aaPanel VPS'ine RAM eklemek mi (docs/25 A0)? §8'in 16 GB / 4 çekirdek varsayımı buna bağlı. Sahipten beklenir.
3. **Panel kısa yolunun adı:** `/yonetim` mağaza başına değiştirilebilir mi (ör. `/panel`, `/giris`)? Öneri: varsayılan `/yonetim`, ayar olarak değiştirilebilir; güvenlik kazancı yoktur (yalnız yönlendirme), yalnız alışkanlık içindir.
4. **Oturum çerezi:** Medusa oturum ayarlarıyla `__Host-` önekli, host'a bağlı çerez verilebiliyor mu? Mağaza No işinde Context7 ile doğrulanır; verilemiyorsa host'a bağlı çerez (`Domain` yok) yeterli sayılır, çünkü kardeş alt alan adlarının hepsi bizim panelimizdir.

## Ek 2026-11-30: ilk ölçüm ve düzeltmeler

Canlı imajla (#592), `NODE_ENV=production`, geçici PostgreSQL 16 ve Redis 7'ye karşı, **boşta ve yük altında değil** ölçüldü:

| | Ölçüm |
|---|---|
| Tek süreç (`shared`), boşta | 363–367 MB (süreç RSS 401 MB); açılış tepe değeri 611 MB |
| İşçi (`MEDUSA_WORKER_MODE=worker`), boşta | 317 MB (RSS 359 MB) |
| Açılış (`/health` 200'e kadar) | 3,5–3,7 sn |
| Boş veritabanında migration | 12–13 sn |

Sonuçlar:

- §8'deki "backend başına 550 MB" tahmini tek süreç için boşta yüksek kalıyor; ancak sunucu + işçi düzeninde mağaza başına boşta yaklaşık 680 MB eder. 10 mağaza için boşta yaklaşık 6,8 GB; tablodaki 5,5 GB bu düzende yetmez. Yük altındaki değer ölçülmeden kesin boyutlandırma yapılmaz.
- Zamanlanmış iş sayısı 59 değil 63'tür.
- Havuzda kuyruk bekleme süresi (15 sn) Medusa 2.22.7 yapılandırmasından ayarlanamaz (`databaseDriverOptions.pool` yalnız `min`, `max`, `idleTimeoutMillis`, `reapIntervalMillis`, `createRetryIntervalMillis` geçirir); PgBouncer'ın `query_wait_timeout` ayarıyla sağlanır.
- Ortak Redis'te Medusa'nın `dtrx:` (workflow kayıtları), `staging:` (gruplu olaylar) anahtarları ve `orchestrator:` kanalı ön ek alamıyor. Kuyruklar ve önbellek mağaza ad alanında (#591), ama bu üç aile mağaza başına Redis ACL ile çitlenemez. Mağaza başına ACL'e geçmeden önce karar verilir: olay yolu ve workflow motoru için mağaza başına küçük bir Redis, ya da Medusa'ya ön ek seçeneği.

## Ek 2026-11-30: Redis ayrımı ve süreç düzeni (sahip kararı)

1. **Olay yolu ve workflow motoru için mağaza başına küçük Redis.** Medusa 2.22.7 `dtrx:` ve `staging:` anahtarlarına ve `orchestrator:` kanalına ön ek veremiyor; çekirdeğe yama yapılmaz (§1). Bu yüzden her mağazanın olay yolu ve workflow motoru kendi küçük Redis'ine bağlanır (yalnız o mağazanın kapsayıcılarının paylaştığı ağda, `maxmemory` ile sınırlı). Ortak Redis kilitleri, oturumları, önbelleği, hız sınırlarını ve ad alanlı diğer aileleri tutmaya devam eder. Backend bu iki modülü ayrı bir Redis adresine yönlendirebilir; ayar verilmezse bugünkü davranış (tek `REDIS_URL`) sürer.
2. **Süreç düzeni pakete göre.** Küçük mağaza tek ortak süreçte (`shared`) çalışır: canlı imajla boşta ≈ 365 MB. Sunucu + işçi ayrımı (boşta ≈ 680–830 MB) yalnız büyük mağazalara verilir; seçim mağaza (paket) başınadır. §7.2'deki "sunucu / işçi ayrımı F16'ya baştan girer" maddesi böyle okunur: ayrım hazırdır, varsayılan değildir.

## Ek 2026-12-02: adres yapısı

> **Durum: kabul edildi (sahip, 2026-12-02).** Adres düzeni sahiplerin kararıdır (Deniz + Oğuzhan). Sahip (Deniz) aynı gün şunları da kararlaştırdı: mağaza kodu slug'dır; yedek vitrinler ayrı kayıtlı alan adına gider; Mağaza No iç kimlik ve destek numarası olarak kalır; `panel.<platform>` sayfası kalır; kimlik başına giriş kilidi canlı öncesi zorunludur; benzer kod uyarısı yapılır; `__Host-` oturum çerezleri zorunludur. "Uygulama kararı" diye işaretli maddeler sahibe sorulmadı; en küçük güvenli değişiklik olarak seçildi. Bu ek yalnız karardır; kod, şablon ve test ayrı PR'larda değişir (§12).

### 1. Karar

§3'teki `<mağaza-no>.panel.<platform>` adresi ve Mağaza No soran giriş kapısı kullanıcı için hantal bulundu. Yeni düzen:

| Adres | Ne | Kim |
| --- | --- | --- |
| `<mağaza-kodu>.<platform>` | Mağazanın paneli ve panelin kullandığı backend yolları (bugünkü `<no>.panel.<platform>`'un yerine) | Mağaza sahibi ve personeli |
| `cp.<platform>` | Üst panel | Yalnız Quant Dijital; Cloudflare Access arkasında |
| `files.<platform>` | Nesne deposu | Mağazalar (yazma, platform ağından), ziyaretçiler (okuma) |
| `panel.<platform>` | Yönlendirme sayfası: mağaza kodu → `<mağaza-kodu>.<platform>` (hiçbir sunucuya sormaz) | Adresini unutan sahip |
| Mağazanın kendi alan adı | Vitrin | Ziyaretçi |
| `<mağaza-kodu>.<vitrin-alan-adı>` | Kendi alan adı olmayan mağazanın vitrini (yedek vitrin), vitrin alan adı ayarlıyken | Ziyaretçi |
| `<mağaza-kodu>-vitrin.<platform>` | Aynı yedek vitrin, vitrin alan adı ayarlı değilken (ara durum) | Ziyaretçi |

`<platform>` hâlâ kararlaştırılmadı (açık soru 1 açık kalır) ve tek yapılandırma değeridir (`QT_DOMAIN`, üst panelde `PLATFORM_DOMAIN`); hiçbir alan adı koda yazılmaz. `<vitrin-alan-adı>` ikinci yapılandırma değeridir: platformdan **ayrı bir kayıtlı alan adı**, o da henüz seçilmedi. Uygulama bu değeri baştan taşır; ilk dış mağazadan önce ayarlanır. `-vitrin` son eki yalnız ara durum içindir, çünkü `<kod>.<platform>` paneldir. Yalnız örnek olsun diye: platform `qticaret.com` olsaydı My L'arte'nin paneli `mylarte.qticaret.com` olurdu.

Sahip adresinde numara görmez; kendi adresinde e-posta + şifre (+2FA) ile girer.

### 2. Gerekçe

- **Mağaza başına ayrı origin korunur:** oturum ve tarayıcı depolaması mağazalar arasında ayrıdır, adr/0022 §4 (aynı origin, CORS yok) olduğu gibi kalır.
- **Her ad tek seviyedir:** Cloudflare'in ücretsiz Universal SSL'i (`<platform>` ve `*.<platform>`) yeter, turuncu bulut ücretsiz planda çalışır. Bugünkü iki seviyeli adlar (`*.panel.`, `*.shop.`) bunu sağlamaz. Vitrin alan adı ikinci bir bölgedir; orada da adlar tek seviyedir.
- **Kaynak sertifikası sadeleşir:** bölge başına iki ad (`<platform>`, `*.<platform>`; vitrin alan adı ayarlıysa `<vitrin-alan-adı>`, `*.<vitrin-alan-adı>`).

### 3. Reddedilen: yol tabanlı düzen

`panel.<platform>/<mağaza-kodu>/` reddedildi: bütün mağazalar tek origin'i paylaşır, paneldeki tek bir XSS öbür mağazaların oturumuna ve tarayıcı depolamasına uzanır. "Reddedilen seçenekler" tablosundaki "Her şey tek panel origin'inde" satırıyla aynı gerekçe.

### 4. Değerlendirme: kararın gözden kaçırdıkları

Karar yazılırken kodda denetlendi. Bulgular adres düzenini değiştirmedi; her birinin sonucu aşağıda karar olarak yazılıdır.

**4.1 Kardeş alt alan adları ve çerez.** Yeni düzende bütün paneller, üst panel, depo ve `-vitrin` vitrinleri aynı kayıtlı alan adının kardeşleridir. Bir kardeşte çalışan betik `Domain=<platform>` ile çerez yazabilir; tarayıcı bunu bütün kardeşlere yollar. Bizim çerezlerimizin host'a bağlı olması bunu engellemez.

- Mağaza backend'inin oturum çerezi bugün Medusa'nın varsayılan adıyla `connect.sid`'dir, `Domain` yoktur, canlıda `Secure`, `HttpOnly`, `SameSite=Lax` (`apps/backend/medusa-config.ts:91-92`, `apps/backend/src/api/http/csrf.ts:29`). Üst panelinki `qt_cp.sid`, `SameSite=Strict` (`apps/control-plane/medusa-config.ts:28-29`, `apps/control-plane/src/lib/session-cookie.ts:9`).
- Giriş oturum kimliğini yenilemez; yenileme yalnız şifre değişiminde ve destek erişiminde vardır (`apps/backend/src/api/http/staff-sessions.ts:229`, `apps/backend/src/api/auth/support-access/route.ts:123`). Yani bir kardeşten ekilen oturum kimliği girişten sonra da geçerli kalabilir (oturum sabitleme). Etkiyi daraltan: `COOKIE_SECRET` mağaza başınadır (`apps/control-plane/src/lib/provisioning/shop-env.ts:17`), kimliğin hedef mağazanın kendi verdiği bir kimlik olması gerekir. Medusa'nın girişten önce oturum yazıp yazmadığı (`saveUninitialized` varsayılanı) bu işte denenmedi; uygulama işinde denenir.
- `__Host-` öneki Medusa yamalanmadan verilebilir: `sessionOptions.name` desteklenir (üst panel bugün kullanıyor; Context7, Medusa 2.22.3 belgesi) ve önekin şartları (`Secure`, `Path=/`, `Domain` yok) canlıda zaten sağlanıyor. Tarayıcı `__Host-` adlı bir çerezin `Domain` ile yazılmasını reddeder, kardeş ekemez. Vitrin bütün çerezlerinde bunu zaten yapıyor (`apps/storefront/src/lib/security/cookies.ts:14`). Bu, açık soru 4'ü kapatır: verilebilir.
- §3.1'deki "kardeş alt alan adlarının hepsi bizim panelimizdir (kullanıcı içeriği yok)" varsayımı bugünkü düzende de doğru değildi (`<no>.shop.<platform>` kardeşti) ve yeni düzende hiç doğru değildir. Vitrinde mağazanın kendi betiği yoktur (serbest kod bloğu yok; yalnız biçimi denetlenen GA4 ve Meta kimlikleri, `apps/storefront/src/lib/analytics/ids.ts:16-17`), ama Google ve Meta betikleri çalışır. gtag `cookie_domain` verilmeden kurulur (`apps/storefront/src/lib/analytics/loaders.ts:93`), yani `_ga` çerezini kayıtlı alan adına yazar: `-vitrin` vitrinlerinin ölçüm çerezleri bütün panellere, üst panele ve öbür mağazaların vitrinlerine gider (mağazalar arası ziyaretçi eşleşmesi, KVKK; gereksiz başlık yükü). Meta'nın `_fbp` çerezi de aynıdır.
- `__Host-` çerez bombasını engellemez: bir kardeş `<platform>` geneline büyük çerezler yazarsa o tarayıcıda bütün paneller 400 döner (`infra/nginx/templates/00-http.conf.template:14-15`).

**Karar (4.1, sahip):**
1. Oturum çerezleri canlıda `__Host-` önekli olur (mağaza backend'i ve üst panel; geliştirmede bugünkü adlar). Zorunlu.
2. Yedek vitrinler ilk dış mağazadan önce **ayrı bir kayıtlı alan adına** alınır. Vitrin alan adı ikinci yapılandırma değeridir: ayarlıysa yedek vitrin `<kod>.<vitrin-alan-adı>`, değilse `<kod>-vitrin.<platform>`. Panellere çerez ekmeyi, ölçüm çerezi sızıntısını ve çerez bombasını birlikte yalnız bu kapatır. Kendi mağazamız (kendi alan adı var) bundan etkilenmez.
3. Public Suffix List başvurusu yapılmaz.
4. Platform adındaki vitrinde (ara durum) gtag `cookie_domain: "none"` ile kurulur (çerez host'ta kalır). **Uygulama kararı:** aynı ayar vitrin alan adındaki yedek vitrinlerde de kullanılır; orada da mağazalar kardeştir ve `_ga` yoksa mağazalar arasında paylaşılır. Meta pikselinin `_fbp` çerezini host'ta tutan belgelenmiş bir ayarı yok; **sahip kararı (2026-12-03):** yedek vitrinde (iki durumda da) Meta pikseli hiç yüklenmez (betik yok, `fbq` yok, `_fbp` yok); yedek vitrin kararı GA4'ünkiyle aynıdır (`PLATFORM_DOMAINS`, `cookieHostOnly`). Mağazanın kendi alan adında piksel olduğu gibi çalışır. Sipariş Meta'ya Conversions API ile yine gider (`_fbp` olmadan, e-posta, telefon, IP ve tarayıcıyla eşleşir). Panelde Meta ayarı, ana alan adı girilmemiş mağazaya piksel için kendi alan adını bağlamasını söyler.

**4.2 Ad çakışması ve taklit.** Mağaza kodları platformun kendi adlarıyla aynı ad alanını paylaşır.

- **Bulgu: mağaza kodu zaten var, adı `slug`.** Üst paneldeki slug önerilen biçimin aynısıdır (`^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$`: 3–30 karakter, harfle başlar, çift ve sonda tire yok, `apps/control-plane/src/lib/tenants/slug.ts:9`), kurulumda operatör seçer (addan öneri + uygunluk denetimi), **değişmez** (`apps/control-plane/src/api/admin/cp/tenants/[id]/route.ts:34`, adr/0061 §2) ve yaklaşık 70 adlık ayrılmış listesi vardır (`slug.ts:11-81`: `www`, `panel`, `api`, `mail`, `admin`, `giris`, `login`, `secure`, `auth`, `odeme`, `qticaret`, `destek`, `www2` dahil). §3.4'teki "slug değişebilir, adrese bağlanmaz" cümlesi kodla ve adr/0061 ile çelişiyordu.
- **Karar (sahip): yeni alan açılmaz; mağaza kodu slug'dır.** İkinci bir kimlik (kod + slug + numara + `ten_`) bakım yüküdür ve iki ayrı ayrılmış liste demektir.
- Eksikler: (a) `files` listede yok, bugün `files` slug'lı mağaza açılabilir (`cp` iki harf olduğu için biçimden döner); (b) `-vitrin` ile biten kod reddedilmiyor: `abc-vitrin` kodlu mağazanın paneli `abc` mağazasının vitrin adıyla aynı ada düşer; (c) tekillik yalnız yaşayan satırlardadır (`apps/control-plane/src/modules/tenants/models/tenant.ts:95`), silinen mağazanın kodu yeniden verilebilir; Mağaza No'daki gibi bütün satırları kapsayan dizin gerekir (`IDX_tenant_shop_no_ever` örneği); (d) liste iki yerde kopyadır (`apps/control-plane-panel/src/features/tenants/slug.ts:7`), tek kaynağa (`packages/types`) taşınır.
- Listeye eklenecekler: `files`, `cp`, `vitrin`, `dosya`, `img`, `git`, `vpn`, `sso`, `id`, `oauth`, `pay`, `checkout`, `sepet`, `guvenlik`, `security`, `hesabim`, `musteri`, `bayi`, `partner`, `kurumsal`, `kampanya`, `ticaret`, `quantdijital`, `internal`, `origin`, `direct`, `ws`, `m`. Liste büyüyebilir; yeni platform adı eklenmeden önce o adı taşıyan mağaza olmadığı denetlenir.
- Kodu operatör seçer (bugünkü gibi); addan türetme yalnız öneri olarak sunulur. **Karar (sahip): benzer kod uyarısı.** Benzer görünen kodlar (`my-larte` / `mylarte`, `0`/`o`, `1`/`l`) için: tireler atılıp `0→o`, `1→l` çevrildikten sonra var olan bir kodla aynıysa operatöre uyarı gösterilir (engel değil).
- Bilinmeyen her ad (`yanlis.<platform>`) artık mağaza paneli sunucusuna düşer ve "mağaza bulunamadı" sayfasını görür; bugün yalnız `*.panel.` altı düşüyordu. Sonradan açılacak her platform adı (ör. `api.`) nginx'te tam adla tanımlanmalıdır, yoksa mağaza sunucusu cevaplar.

**4.3 Tahmin edilebilirlik.** Mağaza No rastgeleydi; `mylarte` gibi bir kod tahmin edilir, herkes mağazanın giriş sayfasını bulur. Numara da sır sayılmıyordu (§3.4). Girişi bugün koruyanlar:

- Turnstile, personel girişinde zorunlu (`apps/backend/src/api/http/turnstile-routes.ts:41-43`).
- Hız sınırı: adres başına 15 dakikada 50, adres + e-posta başına 10 (`apps/backend/src/lib/security/rate-limit/profiles.ts:20-24`); 5 denemeden sonra iş kanıtı (`apps/backend/src/api/http/fraud-routes.ts:121-124`); nginx'te adres başına saniyede 10 istek (`00-http.conf.template:46`).
- 2FA personel için varsayılan zorunlu (`apps/backend/src/modules/platform-settings/sections/security.ts:33`, `apps/backend/src/api/http/staff-guard.ts:127`).
- Eksik: adresler arası, kimlik başına kilit yok (`profiles.ts:6-8` bunu "hesap kilidiyle gelir" diye not eder). Dağıtık şifre denemesini bugün Turnstile ve 2FA tutar.

**Karar (4.3, sahip):** bugünkü koruma kodun tahmin edilebilir olmasını taşır; adres kararı değişmez. Kimlik başına giriş kilidi **canlı öncesi zorunludur**: kalıcı kilit değil artan gecikme (ör. bir kimlik için hangi adresten gelirse gelsin 10 başarısız denemeden sonra 1 dakika, sonra 5, sonra 30) ve hesap sahibine bildirim e-postası. Kendi PR'ıdır, adres değişikliğine bağlı değildir (§12). Bilinen bedeli: e-postayı bilen biri sahibin girişini geciktirebilir; gecikmenin tavanı ve doğru şifreyle 2FA'yı geçen girişe nasıl davranılacağı o PR'da tasarlanır.

`panel.<platform>` sayfası hangi kodların var olduğunu sızdırmaz, böyle kalmalıdır: statiktir, adresi şablondan kurar, hiçbir sunucuya sormaz (`apps/control-plane-panel/src/features/shop-entry/entry.ts:64-67`; arama yolu canlıda kapalı, `apps/control-plane/src/lib/tenants/shop-entry-lookup.ts:27`). Kodun var olup olmadığı yine de `<kod>.<platform>`'un kendisinden anlaşılır (giriş sayfası ya da "mağaza bulunamadı"); bu kaçınılmazdır.

**4.4 Yönlendirme.** nginx bugün backend adını host'taki numaradan kurar (`s<no>.<bölge>`, `infra/nginx/templates/40-shop-panel.conf.template:20`) ve Docker DNS'inden çözer; mağaza başına dosya yoktur. Kodla üç yol:

| Yol | Değerlendirme |
| --- | --- |
| Koda göre ek ağ takma adı | **Uygulama kararı.** Kapsayıcı açılırken numaralı takma adın yanına kodlu takma ad verilir; nginx kodu host'tan okur, adı yine Docker DNS'inden çözer. Dosya yok, yeniden yükleme yok; `infra/nginx/README.md`'deki "mağaza başına dosya yok" kararı korunur. |
| Üretilen harita dosyası (kod → numara) | Her yeni mağazada dosya yazımı + `nginx -s reload`; üst panele nginx yapılandırmasına yazma yetkisi gerekir (bugün yalnız özel alan adında, elle). |
| Kaynakları koda göre yeniden adlandırmak | Veritabanı, rol, Redis kullanıcısı, depo anahtarı ve bucket'lar, durum klasörü, etiketler numaradan türer (`apps/control-plane/src/lib/provisioning/docker/names.ts`); hepsini değiştirmek büyük ve kazançsız bir iştir. |

Takma ad ayrı etiket altında verilir: `<kod>.k.<bölge>` (backend) ve `<kod>.v.<bölge>` (vitrin). Düz `<kod>.<bölge>` olmaz: `s123456` geçerli bir koddur ve başka mağazanın `s<no>` adıyla çakışır; `<kod>-web` de `<kod>-web` kodlu mağazayla çakışır. İç adlar (kapsayıcı, ağ, veritabanı, depo) numarada kalır.

nginx'te ara durumda `-vitrin` adları ile panel adları aynı jokere (`*.<platform>`) düşer; joker ad düzenli ifadeli addan önce eşleştiği için ikisi tek haritayla ayrılır (önce `-vitrin` son eki, sonra kod), iki ayrı joker sunucuyla değil. Vitrin alan adı ayarlıyken yedek vitrinlerin kendi joker sunucusu olur (`*.<vitrin-alan-adı>`).

**Uygulama kararı: özel alan adı haritaları.** `domains.map` (alan adı → mağaza) Mağaza No ile anahtarlı kalır; özel alan adının vitrini numaralı takma addan bulunur (`infra/nginx/templates/10-default.conf.template:46`). `primary.map` için aynısı **olmaz**: bu harita host'tan okunan mağazadan birincil alan adını bulur (301 ve panelin `frame-src`'si, `00-http.conf.template:74-83`) ve host artık numarayı değil kodu taşır. `primary.map` koda göre anahtarlanır (`mylarte mylarte.com;`).

**4.5 Diğer bulgular.**

- **`<slug>.<platform>` bugün vitrin adı olarak kayıtlı.** Üst panel her mağazaya `platform_subdomain` türünde, birincil ve doğrulanmış `<slug>.<PLATFORM_DOMAIN>` alan adı yazar (`apps/control-plane/src/lib/tenants/hostname.ts:10`, `apps/control-plane/src/modules/tenants/service-records.ts:93-101`) ve plan belgesinde vitrin host'u olarak kullanır (`apps/control-plane/src/lib/fleet/plan-content.ts:144-147`). Yeni kararda bu ad paneldir. Kayıt yedek vitrin adı olur (`<slug>.<vitrin-alan-adı>` ya da ara durumda `<slug>-vitrin.<platform>`). **Uygulama kararı:** geliştirmedeki var olan satırlar migration içinde düzeltilir (canlı veri yok; kural yine geri uyumlu migration). Vitrin alan adı sonradan ayarlanınca bu satırların yeniden yazılması ve eski addan yenisine 301 de o işin parçasıdır.
- **Gönderilmiş eski adresli davet yok:** canlı kurulum yok, platform alan adı kararlaştırılmadı (`apps/control-plane/src/lib/env.ts:77`); geliştirmedeki davetler `localhost` adreslidir (`apps/control-plane/src/lib/provisioning/invite-link.ts:30-32`).
- **`/yonetim` kısa yolu** artık giriş kapısına değil doğrudan mağazanın paneline gider (`PANEL_ORIGIN` vitrinde zaten var, `apps/control-plane/src/lib/provisioning/docker/web.ts:138`); vitrinin backend'e numara sorması kalkar (`apps/storefront/src/lib/panel-entry.ts:34-53`).
- **Yedek vitrin adı ve SEO:** özel alan adı bağlanınca platform vitrin adı birincil alan adına 301 verir (`infra/nginx/templates/50-storefront.conf.template:18-20`) ve vitrin kanonik host'a yönlendirir (`apps/storefront/src/lib/seo/paths.ts:275`); bu korunur. Alan adı olmayan mağazanın sayfaları platformun (ya da vitrin alan adının) altında dizine girer; alan adı sonradan bağlanırsa 301 ile taşınır.
- **Tema önizlemesi (CSP):** panelin `frame-src`'si `https://<no>.shop.<platform>` yazıyor (`40-shop-panel.conf.template:21`); mağazanın yedek vitrin adı olur (iki durumdan hangisi geçerliyse). Vitrinin `frame-ancestors`'ı `PANEL_ORIGIN`'den gelir (`apps/storefront/src/lib/env.ts:112-113`), kendiliğinden doğru olur.
- **Cloudflare Access ve SES kancaları:** `cp.<platform>` Access arkasına alınınca `/hooks/ses` ve `/hooks/ses-inbound` (`infra/nginx/templates/20-control-plane.conf.template:29-42`) için atlama kuralı gerekir; yoksa SES bildirimleri kesilir.
- **Mağazaların kendi alan adları** bizim Cloudflare bölgemizde değildir; kaynak sunucu doğrudan trafiğe açık kalır (`infra/nginx/README.md:55`), bu karar onu değiştirmez.

### 5. Mağaza kodu kuralları

1. Mağaza kodu üst paneldeki `slug`'dır (sahip kararı, 4.2); yeni alan yoktur. Kurulumda operatör seçer, **hiç değişmez**.
2. Biçim: 3–30 karakter, küçük ASCII harf, rakam ve tek tire; harfle başlar, tireyle bitmez, çift tire yok. Türkçe karakter ve punycode yok.
3. Ayrılmış adlar reddedilir: bugünkü liste + 4.2'deki ekler + `-vitrin` ile biten her kod (vitrin alan adı ayarlansa da ayrılmış kalır). Liste tek yerde durur (`packages/types`), üst panel ve üst panel arayüzü oradan okur.
4. Tekil ve kalıcıdır: kapanan ya da silinen mağazanın kodu yeniden verilmez (bütün satırları kapsayan dizin).
5. Kod sır değildir; kimlik doğrulamanın parçası sayılmaz.
6. Var olan bir koda benzeyen kod operatöre uyarıyla gösterilir, engellenmez (4.2).

### 6. Mağaza No (sahip kararı)

Mağaza No bütün adreslerden, giriş sayfasından ve davet e-postasından çıkar; **iç kimlik ve panelin Ayarlar ekranında gösterilen destek numarası olarak kalır**:

- Kalır: kapsayıcı, ağ, veritabanı, rol, Redis kullanıcısı, depo anahtarı ve bucket adları, durum ve yedek klasörleri (`names.ts`, `object-store-policy.ts:9-13`, `redis-acl.ts:30`, `store.ts:21-27`); üst panelde liste, arama ve mağaza sayfası; plan belgesindeki `shop_no`; panelde Ayarlar > Mağaza profili'ndeki kopyalanabilir numara (destekle konuşurken söylenen, rastgele ve kısa kimlik).
- Çıkar: `panel.<platform>` sayfasındaki numara alanı (yerine kod), davet e-postasındaki "önce bu numarayı yazarsınız" cümlesi (yerine panel adresi), giriş sayfasındaki "Mağaza No" satırı, vitrinin `?no=` yönlendirmesi, nginx'te host'tan numara okuyan haritalar.
- Gerekçe: numarayı kaldırmak bütün iç adları yeniden adlandırmak demektir (4.4) ve kazancı yoktur; kod görünen ad, numara iç ad olur.

### 7. Uygulama kısıtları

- Medusa çekirdeği yamalanmaz (§1).
- Oturum çerezi host'a bağlı kalır: `Domain` niteliği yok, `<platform>` geneline hiçbir çerez yazılmaz; canlıda `__Host-` önekli (4.1).
- Panel girişi, 2FA ve hız sınırı mantığı değişmez; giriş mağazanın kendi backend'inde kalır. Giriş kapısı kimlik bilgisi almaz.
- Alan adları yapılandırma değeridir (platform ve vitrin alan adı); koda ya da şablona alan adı yazılmaz.
- `panel.<platform>` sayfası hiçbir sunucuya sormaz (4.3).
- İç adlar numaradan türemeye devam eder; nginx için mağaza başına dosya yazılmaz (4.4).
- Kimlik başına giriş kilidi canlıya çıkışın ön şartıdır (4.3).

### 8. Deneme ortamı notu

İlk deneme platformun kendi bölgesi yerine başka bir bölgenin alt alanında koşarsa (ör. `ticaret.<başka-alan>`), adlar iki seviyeli olur (`mylarte.ticaret.<başka-alan>`). Cloudflare'in ücretsiz sertifikası bunu kapsamaz: gri bulut + o bölge için Let's Encrypt joker sertifikası (DNS-01) gerekir. Platform alan adının kendisinde denemek bunu ortadan kaldırır. Çerez açısından da fark vardır: alt bölgede kardeşler o bölgedeki diğer her şeyi de kapsar. Aynı tek seviye kuralı vitrin alan adı için de geçerlidir.

### 9. Bu ek ADR-0091'in hangi kısımlarının yerini alır

| Kısım | Ne olur |
| --- | --- |
| §3.1 | Adres `<mağaza-kodu>.<platform>` olur. "Kardeşlerin hepsi bizim panelimizdir" cümlesi geçersizdir (4.1); `__Host-` zorunlu olur. Gerisi (aynı origin, CORS yok, giriş kodu değişmez) geçerlidir. |
| §3.2 | "Tek giriş kapısı" yönlendirme sayfasına iner ve kalır: Mağaza No değil kod sorar. Kimlik bilgisi almaması, üst panele sormaması ve hız sınırı geçerlidir. |
| §3.3 | `/yonetim` giriş kapısına değil doğrudan `<mağaza-kodu>.<platform>`'a yönlendirir. |
| §3.4 | Mağaza No adresten, giriş sayfasından ve davetten çıkar; iç kimlik ve Ayarlar'daki destek numarası olarak kalır (§6). "Slug değişebilir, adrese bağlanmaz" cümlesi kalkar: slug değişmez ve adrestir. "Davet e-postasında görünür" kalkar. |
| §2 tablosu | "joker DNS + joker SSL" tek seviyeli joker olarak okunur (platform ve vitrin alan adı için ayrı ayrı). |
| §4 | Mağazanın platformdaki vitrin adı `<no>.shop.<platform>` değil yedek vitrin adıdır (§1). Gerisi geçerlidir. |
| §10 madde 2 | "Mağaza No ve `panel.<platform>` giriş kapısı" yapıldı; bu ekle yeniden işlenir. |
| Sonuçlar, 5. madde | "nginx mağaza haritası (provisioner yazar)" kalkar (Docker DNS, 4.4); "davet e-postası Mağaza No'yu gösterir" kalkar. |
| Açık soru 1 | **Açık kalır.** |
| Açık soru 3 | Geçerli. |
| Açık soru 4 | Kapanır: `__Host-` verilebilir ve zorunludur (4.1). |
| "Reddedilen seçenekler" | Yol tabanlı düzen eklenir (§3 bu ekte). |

docs/25'in başındaki `<mağaza-no>.panel.<platform>` notu ve `infra/nginx/README.md` bu eke göre güncellenir.

### 10. Etkilenen dosyalar

- **nginx:** `infra/nginx/templates/00-http.conf.template` (host haritaları, `primary.map` anahtarı), `10-default`, `30-panel-entry`, `40-shop-panel`, `50-storefront`; `snippets/tls-platform.conf`; `errors/magaza-bulunamadi.html`; `README.md`; `test/test-nginx.sh`. `20-control-plane` ve `60-files` değişmez.
- **Docker ve belgeler:** `infra/docker/prod.env.example`, `compose.prod.yml` (vitrin alan adı değeri), `apps/control-plane/env.example`; `docs/08-devops.md`, `docs/25-canliya-alma-listesi.md`, `docs/06-admin-ux.md`, `docs/01-mimari.md`, `docs/runbooks/sunucu-tasima.md`, `docs/runbooks/docker-kurulum-akisi*`.
- **Ortak tipler:** `packages/types/src/control-plane/` (kod deseni ve ayrılmış adlar tek kaynak; `shop-no.ts` kalır).
- **Üst panel:** `apps/control-plane/src/lib/tenants/slug.ts`, `hostname.ts`, `availability.ts`, `shop-entry.ts`, `shop-entry-lookup.ts`; `modules/tenants/models/tenant.ts` + yeni migration; `modules/tenants/service-records.ts`; `lib/provisioning/docker/names.ts`, `shop-env.ts`, `web.ts`, `docker-provisioner.ts`; `lib/provisioning/provisioner.ts`, `provider.ts`, `invite-link.ts`; `lib/env.ts` (vitrin alan adı); `lib/mail/invite.ts`, `messages.ts`; `workflows/provisioning/target.ts`, `steps-setup.ts`; `medusa-config.ts`, `lib/session-cookie.ts`.
- **Üst panel arayüzü:** `apps/control-plane-panel/src/features/shop-entry/*`, `features/tenants/slug.ts`, `locales/tr.json`, `locales/en.json`; derleme değişkeni `VITE_SHOP_PANEL_URL_TEMPLATE`.
- **Mağaza backend'i:** `apps/backend/medusa-config.ts`, `src/api/http/csrf.ts` (çerez adı); `src/api/admin/public-config/route.ts`.
- **Panel:** `apps/panel/src/features/auth/pages/login-page.tsx`, `features/settings/components/shop-no-chip.tsx`, `locales/*.json`.
- **Vitrin:** `apps/storefront/src/lib/panel-entry.ts`, `env.ts`, `env.example`, `lib/analytics/loaders.ts`.
- **Giriş kilidi (ayrı PR):** `apps/backend/src/lib/security/rate-limit/`, `apps/backend/src/api/http/fraud-routes.ts`, bildirim e-postası şablonu.
- **Testler:** yukarıdakilerin birim testleri, üst panelin `shop-entry`, `tenants`, `tenant-domains`, `provisioning` HTTP testleri, backend'in oturum çerezi okuyan HTTP testleri, nginx denemesi.

Satır düzeyinde liste işin raporundadır, PR sırası §12'dedir; #614 ve #616 (mağaza başına depo anahtarı) 2026-12-01'de birleşti, çakışma yoktur.

### 11. Açık noktalar

1. **Platform alan adı** (açık soru 1) hâlâ bekliyor; en son verilecek.
2. **Vitrin alan adının kendisi** (ikinci değer) de seçilmedi; ilk dış mağazadan önce gerekir.
3. **Uygulamada doğrulanacak: oturum kimliği.** Medusa'nın `saveUninitialized` varsayılanı (girişten önce oturum yazılıyor mu) ve girişte oturum kimliğinin yenilenmesi gerekip gerekmediği (4.1). `__Host-` çerez ekmeyi kapatır; yenileme ikinci duvar olur.
4. **Uygulamada doğrulanacak: Cloudflare Access.** `cp.<platform>` Access arkasındayken SES kancaları (`/hooks/ses`, `/hooks/ses-inbound`) için atlama kuralı (4.5).

### 12. Uygulama sırası

| # | PR | `security-reviewer` |
| --- | --- | --- |
| 1 | Kod kuralları: desen ve ayrılmış adlar tek kaynakta, `-vitrin` son eki kuralı, yeni ayrılmış adlar, benzer kod uyarısı, slug için bütün satırları kapsayan tekil dizin, `platform_subdomain` adının yedek vitrin adına çevrilmesi ve var olan satırların düzeltilmesi | Evet (migration) |
| 2 | `__Host-` oturum çerezleri (mağaza backend'i ve üst panel), CSRF'teki çerez adı, açık nokta 3'ün denenmesi | Evet (auth; gerekirse `code-reviewer`) |
| 3 | Yönlendirme: koda göre ağ takma adları, panel ve vitrin origin'leri, mağaza ortam değişkenleri, vitrin alan adı değeri, nginx şablonları ve denemesi, `primary.map` anahtarı, docs/08 ve nginx README | Evet (kenar, CORS, CSP) |
| 4 | Kullanıcıya görünen: `panel.<platform>` sayfası kod sorar, davet e-postası, giriş sayfası ve Ayarlar'daki numara, vitrinin `/yonetim` yolu, çeviriler, gtag `cookie_domain`, docs/06, docs/25, runbook'lar | Hayır (davet bağlantısının mantığı değişirse evet) |
| 5 | Kimlik başına giriş kilidi: artan gecikme + hesap sahibine bildirim e-postası (4.3) | Evet (auth) |

Sıra 1 → 2 → 3 → 4. 5 bağımsızdır, paralel yürüyebilir, canlıdan önce birleşmiş olmalıdır.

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

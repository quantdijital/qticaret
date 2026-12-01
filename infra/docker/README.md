# infra/docker

| Dosya                                             | Ne                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `compose.dev.yml`                                 | Geliştirme servisleri (`pnpm db:up`)                                                    |
| `backend.Dockerfile`                              | Mağaza backend imajı (docs/08 "Üretim imajı")                                           |
| `control-plane.Dockerfile`                        | Üst panel imajı: Medusa uygulaması + `docker` CLI, `pg_dump`/`psql`, `age`, `backup.sh` |
| `compose.prod.yml`                                | Canlı sunucunun ortak servisleri (aşağıda)                                              |
| `prod.env.example`                                | `compose.prod.yml` ayarlarının şablonu (`/etc/qticaret/compose.env`)                    |
| `init-secrets.sh`                                 | Ortak servislerin şifre dosyaları (yalnız eksik olanı üretir)                           |
| `postgres/`, `pgbouncer/`, `redis/`, `seaweedfs/` | Servislerin ayar ve açılış dosyaları                                                    |
| `firewall/`                                       | Platform ağının DOCKER-USER kuralları ve systemd birimi                                 |

## Canlı sunucu: kurulum

```sh
sudo mkdir -p /etc/qticaret && sudo chmod 0700 /etc/qticaret
sudo infra/docker/init-secrets.sh /etc/qticaret/secrets
sudo cp infra/docker/prod.env.example /etc/qticaret/compose.env       # değerleri düzelt
sudo install -m 0600 /dev/null /etc/qticaret/control-plane.env        # apps/control-plane/env.example'dan
sudo install -m 0755 infra/docker/firewall/docker-user.sh /usr/local/sbin/qt-docker-user
sudo install -m 0644 infra/docker/firewall/qt-docker-user.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now qt-docker-user
C="docker compose -f infra/docker/compose.prod.yml --env-file /etc/qticaret/compose.env"
$C up -d postgres pgbouncer redis seaweedfs
$C run --rm --no-deps control-plane medusa db:migrate --skip-scripts --execute-safe-links
$C up -d
```

Güvenlik duvarı birimi Docker'dan **önce** çalışır (`Before=docker.service`): hiçbir mağaza kuralsız açılmaz. Kurallar atomik değişir (yeni küme hazırlanır, sonra eskisi çıkar), Docker durunca kalkmaz.

Betik uygulanmamışsa ne olur: platform ağında kapsayıcılar birbirine ulaşamaz (`enable_icc=false`; mağaza PgBouncer'a bağlanamaz, sağlık denetimi düşer). **Ama dışarı çıkış ve ana makineye erişim açık kalır** (Docker'ın kendi kuralları): mağaza özel ağlara, 169.254.169.254'e ve ana makinenin servislerine ulaşır. Bu yüzden birim etkin olmalı; `qt-docker-user --print` kuralları gösterir. aaPanel/UFW `INPUT` zincirini yeniden yazarsa (`ufw reload`) betik yeniden çalıştırılır.

## Ağlar

| Ağ                                                  | Kim                                                                                                                   | Nasıl ayrılır                                                                                                                                                        |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qt-platform` (172.30.0.0/22, köprü `qt-platform0`) | Postgres .10, PgBouncer .11, Redis .12, üst panel .14, nginx .20; mağazalar ve komutları 172.30.2.0/23'ten adres alır | `enable_icc=false` + `firewall/docker-user.sh`: mağaza yalnız listelenen servis portlarına; üst panel ve nginx mağazanın 9000'ine; mağaza → mağaza hiçbir portta yok |
| `qt-data` (172.30.4.0/24, `internal`)               | Postgres (`pg-data`), PgBouncer, Redis, SeaweedFS, üst panel, bekçi (`pg-watchdog` .15)                               | dışarı yolu yok, mağaza yok                                                                                                                                          |
| `qt-docker-api` (`internal`)                        | üst panel + Docker API vekili                                                                                         | yalnız bu ikisi                                                                                                                                                      |
| `qt-s<no>` (provisioner açar, `internal`)           | mağazanın süreçleri + olay Redis'i                                                                                    | yalnız o mağaza                                                                                                                                                      |

Dışarı çıkış: mağaza yalnız genel adreslere 80/443/465/587; özel ağlar, 169.254.169.254 (bulut metadata) ve loopback kapalı. Ana makinenin kendisine yalnız 465/587 (aynı makinedeki posta sunucusu). Üst panel dışarıya yalnız 443. Diğer servislerin dışarı çıkışı yok. DNS açıktır (Docker'ın çözücüsü ana makineden sorar): veri sızdırmaya dar bir kanal olarak kalır.

Paylaşılan bağlantılar: bir mağaza adresi Postgres, PgBouncer ve Redis'e aynı anda en çok 64 bağlantı açar (`QT_SHOP_DB_CONN_LIMIT`; fazlası RST). Postgres'te kimliği doğrulanmamış bağlantı 10 sn'de düşer, 5 yuva platform rollerine ayrılmıştır (`reserved_connections`).

IPv6 hiçbir ağda açık değil (`enable_ipv6: false`).

Ana makinede yayımlanan port yok; 80/443 yalnız nginx'te (infra/nginx).

## Boyutlandırma

İlk sunucu 16 GB / 4 çekirdek, yarısı başka işlerde: bize ~8 GB kalıyor. Sınırlar `compose.env`'de, sunucu büyüyünce birlikte büyütülür.

| Servis             | Sınır                         | Boşta ölçülen (2026-11-30) | Gerekçe                                                                                                                                                                                                                                                  |
| ------------------ | ----------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL         | 2 GB, 2 CPU                   | 120 MiB                    | `shared_buffers` 768 MB (8 GB'ın ~%10'u: sunucu başka işlerle paylaşılıyor, işletim sisteminin önbelleği de okuma yapar); `effective_cache_size` 2 GB; `work_mem` 8 MB (100 bağlantı × 8 MB en kötü hâlde 800 MB, sınırın içinde); `max_connections` 100 |
| PgBouncer          | 64 MB                         | 3 MiB                      | veritabanı başına 8 (+2) gerçek bağlantı, `query_wait_timeout` 15 sn                                                                                                                                                                                     |
| Redis (ortak)      | 320 MB, `maxmemory` 200 MB    | 4 MiB                      | `noeviction` (aşağıda); fark AOF yeniden yazımının çatallanma payı                                                                                                                                                                                       |
| SeaweedFS          | 512 MB                        | 30 MiB                     |                                                                                                                                                                                                                                                          |
| Üst panel          | 768 MB (yığın 512 MB)         | 243 MiB                    |                                                                                                                                                                                                                                                          |
| Docker API vekili  | 64 MB                         | 28 MiB                     |                                                                                                                                                                                                                                                          |
| Mağaza (tek süreç) | 1024 MB + olay Redis'i 128 MB | 367 MiB + 5 MiB            | docs/08 "Sınırlar"                                                                                                                                                                                                                                       |

`max_connections`: mağaza başına en çok 12 (PgBouncer 10 + doğrudan 2) ve üst panel, provisioner, yedek için ~30: kural **≥ 12 × mağaza + 30**. 100, ~5 mağazaya yeter; daha fazlasında `PG_MAX_CONNECTIONS` ve `PG_MEM_LIMIT` birlikte büyür.

Sınırların toplamı (ortak servisler ~3,8 GB + nginx, bir mağaza ~1,2 GB + vitrin, komut sürerken +1,5 GB) 8 GB'a sığar; boşta toplam ~0,8 GB.

## Ortak Redis kullanıcıları

`--aclfile` (`/data/users.acl`, kalıcı birimde); `redis.conf`'ta `user`/`requirepass` satırı yok; Redis 7.4.11 (en az 7.4.6 gerekir, docs/08). `redis/start.sh` her açılışta yalnız platformun kullanıcılarını şifre dosyalarından yeniden yazar, diğer satırlara (mağazaların `qt-s<no>` kullanıcıları) dokunmaz:

| Kullanıcı          | Kim                                                                                             | Yetki                                                                                                                                          |
| ------------------ | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `default`          | —                                                                                               | kapalı                                                                                                                                         |
| `qt-provisioner`   | üst panel, `CP_DOCKER_REDIS_ADMIN_URL=redis://qt-provisioner:<redis_admin_password>@redis:6379` | yalnız docs/08'deki kurallar: `ACL`, `SCAN`, `UNLINK`, `PING`, `INFO`, `CLIENT SETINFO/SETNAME/KILL`, `SCRIPT/FUNCTION KILL`; anahtar okuyamaz |
| `qt-control-plane` | üst panelin kendi `REDIS_URL`'i (`redis_shared_password`)                                       | anahtarlar, yönetim komutu ve `FLUSH*`/`MIGRATE` yok; mağazaya verilmez                                                                        |
| `qt-s<no>`         | her mağaza                                                                                      | üst panel yazar (`ACL SETUSER` + `ACL SAVE`), yalnız kendi ad alanı ailelerine (docs/08)                                                       |

2026-11-30 denemesi: `qt-provisioner` ile `ACL SETUSER` + `ACL SAVE` çalıştı, `GET` ve `CONFIG GET` `NOPERM`; mağaza kendi `qt-s<no>` kullanıcısıyla açıldı (`/health` 4 sn). Bu imajdaki tek ret ioredis'in hazır denetimi `INFO`'ydu (#607 kaldırıyor). `busy-reply-threshold 1000`: uzun bir `EVAL` diğerlerine 1 sn sonra `BUSY` der, `SCRIPT KILL` ulaşır.

## Nesne deposu kimlikleri

SeaweedFS'in dinamik (filer'da, birimde duran) kimlikleri kullanılır; sabit bir `-s3.config` dosyası **yoktur**, çünkü onu ezer ve üst panel her mağazanın anahtarını ve bucket'larını gömülü IAM API'siyle ve S3 API'siyle yazar (`-s3.iam.readOnly=false`, S3 ile aynı port, `https://files.<domain>/`, yalnız platform ağından). `seaweedfs/start.sh` her açılışta yalnız platformun iki kimliğini yazar (anahtarlar `weed shell`'e standart girdiden gider) ve önceki sürümün ortak anahtarını (`qt-platform`) ve ortak bucket'ın anonim okumasını siler; mağazaların kimliklerine dokunmaz:

| Kimlik         | Ne                                                                                                                          | Anahtar                                                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qt-iam-admin` | genel Admin: yalnız üst panelin IAM girişi                                                                                  | `s3_admin_access_key_id` / `s3_admin_secret_access_key`; üst panele `CP_DOCKER_S3_ADMIN_URL=https://<anahtar>:<sır>@files.<domain>` ile (`control-plane.env`) |
| `anonymous`    | kendi eylemi yok; var olmalı ki bucket ilkesi imzasız isteğe izin verebilsin                                                | —                                                                                                                                                             |
| `qt-s<no>`     | mağazanın kendisi (üst panel yazar): yalnız `qt-s<no>-public` ve `qt-s<no>-private` içinde nesne okuma/yazma/silme ve liste | anahtar adı `QTS<no>`, sırrı mağazanın çalışma sırlarından (`OBJECT_STORE_SECRET`), yalnız mağazanın 0600 deposunda                                           |

Her mağazanın iki bucket'ı vardır: `qt-s<no>-public` (ürün görselleri, vitrinin bağladığı her dosya; bucket ilkesi herkese yalnız `s3:GetObject` verir, liste yok) ve `qt-s<no>-private` (dışa aktarımlar, içe aktarılan dosyalar, faturalar, kargo etiketleri, iş sonuçları, video kaynakları; ilke yok, anonim eylem yok: yalnız mağazanın anahtarıyla, backend akıtır ya da 5 dakikalık imzalı bağlantı verir). Ayrıntı ve deneme: docs/08 "Nesne deposunda mağazanın kendi anahtarı".

2026-11-30 denemesi (nginx üzerinden, HTTPS; o günkü ortak anahtarla): `qt-platform` ile PUT/GET/imzalı GET; `qt-iam-admin` ile `CreateUser`/`DeleteUser` 200; `qt-platform` ile `CreateUser` 403; anonim GET 200. Açılışta S3 kapısı kimlikler yazılmadan birkaç saniye önce dinlemeye başlar; o an yalnız veri ağından (nginx) ulaşılır.

## Redis bellek

Ortak Redis kilitleri, oturumları, hız sınırı sayaçlarını ve önbelleği tutar; hepsi TTL taşır. `volatile-*` ya da `allkeys-*` atma politikası bir kilidi ya da oturumu önbellek kaydı kadar kolay atar (Redis ayırt edemez): sessizce düşen kilit iki işlemi aynı anda koşturur. Bu yüzden `noeviction`: sınırda yazma yüksek sesle hata verir (kilit 503, giriş başarısız). `used_memory` izlenir (`redis-cli --user qt-admin INFO memory`); %80'i geçerse `REDIS_MAXMEMORY` büyütülür.

## Kalan risk: Docker erişimi

Üst panel mağaza kapsayıcılarını Docker ile açar. Soketi doğrudan almaz; `docker-api` vekili (tecnativa/docker-socket-proxy) yalnız kapsayıcı, ağ, birim, imaj ve `info` uçlarını geçirir; `exec`, `build`, swarm, secret, eklenti ve sistem uçları kapalıdır (2026-11-30 denemesinde `docker exec` 403, `docker build` reddedildi). **Ama vekil istek gövdesine bakmaz:** üst paneli ele geçiren biri `--privileged` ya da `-v /:/host` ile kapsayıcı açabilir (denemede ikisi de geçti). Yani üst panel sunucuda hâlâ root'a eşittir. Daraltmanın yolları (sahip kararı): daemon'a gövdeye bakan bir yetkilendirme eklentisi (ör. OPA docker-authz: `Privileged`, host bağlama, host ağı/PID reddi) ya da mağazalar için ayrı bir rootless Docker daemon'u.

## Kalan risk: mağazanın Postgres'teki payı

Çalışan mağaza yalnız PgBouncer'dan, hiçbir şeyin sahibi olmayan rolüyle (`qt_tenant_s<no>`) girer; migration ve komutlar doğrudan, yalnız komut süresince açılan sahip rolle (`qt_tenant_s<no>_owner`). Çalışan rol zaman aşımını oturumda ya da `ALTER ROLE` ile kendine kaldırabilir, PgBouncer da sorguyu sunucuda durdurmaz; sınırı `pg-watchdog` uygular (60 sn sorgu, 90 sn boşta işlem, 300 sn işlem; docs/08 "Canlıda iki rol, bekçi"); bekçi `unhealthy` olursa izlemeye düşmeli. Kalan: işlem içinde `SET work_mem` (Postgres 16'da kilitlenemez; sınırlayan `temp_file_limit`, Postgres'in bellek sınırı ve bekçinin süresi), bekçinin süreleri içindeki yük ve kilit, ve mağazanın kendi verisini silebilmesi (satır hakkı).

## Kalan risk: nesne deposu

Özel dosyalar mağazanın özel bucket'ındadır (yukarıda); orada anonim okuma yoktur ve nginx de dışarıdan imzasız isteği 403 ile keser (`infra/nginx/snippets/files-private.conf`, iki duvar). Kalan: herkese açık bucket'taki dosyalar adresini bilen herkese açıktır (bilerek: vitrin onları bağlar), ve bir mağazanın imzalı bağlantısı süresi (5 dakika) dolana dek kimin elindeyse onu açar. Nesne deposunun disk ve işlemcisi paylaşılır: içeri girilmiş bir mağaza başkasının dosyasını okuyamaz ama diski doldurabilir (mağaza başına kota yok; SeaweedFS 4.48'de bucket kotası `s3.bucket.quota` ile yönetici işidir, sonraki iş).

## Kalan risk: üst panelin ayarları

Ortak servislerin şifreleri Compose secret dosyasıdır; üst panelin ayarları (veritabanı ve Redis girişleri, ana anahtar) ise `control-plane.env`'den ortam değişkeni olarak gelir: `docker inspect` ve `/proc/1/environ` ile görünür (Docker'a erişen zaten root'tur).

## TLS

Postgres, PgBouncer ve Redis bağlantıları ana makinedeki köprü ağlarında, TLS'siz (`CP_DOCKER_PG_TLS=off`, mağaza adreslerinde `sslmode=disable`). Bu trafiği görebilen ana makinede zaten root'tur. Veritabanı başka bir makineye taşınırsa TLS açılır.

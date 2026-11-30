# infra/docker

| Dosya | Ne |
| --- | --- |
| `compose.dev.yml` | Geliştirme servisleri (`pnpm db:up`) |
| `backend.Dockerfile` | Mağaza backend imajı (docs/08 "Üretim imajı") |
| `control-plane.Dockerfile` | Üst panel imajı: Medusa uygulaması + `docker` CLI, `pg_dump`/`psql`, `age`, `backup.sh` |
| `compose.prod.yml` | Canlı sunucunun ortak servisleri (aşağıda) |
| `prod.env.example` | `compose.prod.yml` ayarlarının şablonu (`/etc/qticaret/compose.env`) |
| `init-secrets.sh` | Ortak servislerin şifre dosyaları (yalnız eksik olanı üretir) |
| `postgres/`, `pgbouncer/`, `redis/`, `seaweedfs/` | Servislerin ayar ve açılış dosyaları |
| `firewall/` | Platform ağının DOCKER-USER kuralları ve systemd birimi |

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

Güvenlik duvarı betiği uygulanmadan platform ağında hiçbir kapsayıcı birbirine ulaşamaz (ağda `enable_icc=false`): mağaza PgBouncer'a bağlanamaz, sağlık denetimi düşer. Bu bilerek böyledir; kural eksikse sistem açık kalmaz, çalışmaz.

## Ağlar

| Ağ | Kim | Nasıl ayrılır |
| --- | --- | --- |
| `qt-platform` (172.30.0.0/22, köprü `qt-platform0`) | Postgres .10, PgBouncer .11, Redis .12, üst panel .14, nginx .20; mağazalar ve komutları 172.30.2.0/23'ten adres alır | `enable_icc=false` + `firewall/docker-user.sh`: mağaza yalnız listelenen servis portlarına; üst panel ve nginx mağazanın 9000'ine; mağaza → mağaza hiçbir portta yok |
| `qt-data` (172.30.4.0/24, `internal`) | Postgres (`pg-data`), PgBouncer, Redis, SeaweedFS, üst panel | dışarı yolu yok, mağaza yok |
| `qt-docker-api` (`internal`) | üst panel + Docker API vekili | yalnız bu ikisi |
| `qt-s<no>` (provisioner açar, `internal`) | mağazanın süreçleri + olay Redis'i | yalnız o mağaza |

Dışarı çıkış: mağaza yalnız genel adreslere 80/443/465/587; özel ağlar, 169.254.169.254 (bulut metadata) ve loopback kapalı. Ana makinenin kendisine yalnız 465/587 (aynı makinedeki posta sunucusu). Üst panel dışarıya yalnız 443. Diğer servislerin dışarı çıkışı yok.

Ana makinede yayımlanan port yok; 80/443 yalnız nginx'te (infra/nginx).

## Boyutlandırma

İlk sunucu 16 GB / 4 çekirdek, yarısı başka işlerde: bize ~8 GB kalıyor. Sınırlar `compose.env`'de, sunucu büyüyünce birlikte büyütülür.

| Servis | Sınır | Boşta ölçülen (2026-11-30) | Gerekçe |
| --- | --- | --- | --- |
| PostgreSQL | 2 GB, 2 CPU | 120 MiB | `shared_buffers` 768 MB (8 GB'ın ~%10'u: sunucu başka işlerle paylaşılıyor, işletim sisteminin önbelleği de okuma yapar); `effective_cache_size` 2 GB; `work_mem` 8 MB (100 bağlantı × 8 MB en kötü hâlde 800 MB, sınırın içinde); `max_connections` 100 |
| PgBouncer | 64 MB | 3 MiB | veritabanı başına 8 (+2) gerçek bağlantı, `query_wait_timeout` 15 sn |
| Redis (ortak) | 320 MB, `maxmemory` 200 MB | 4 MiB | `noeviction` (aşağıda); fark AOF yeniden yazımının çatallanma payı |
| SeaweedFS | 512 MB | 30 MiB | |
| Üst panel | 768 MB (yığın 512 MB) | 243 MiB | |
| Docker API vekili | 64 MB | 28 MiB | |
| Mağaza (tek süreç) | 1024 MB + olay Redis'i 128 MB | 367 MiB + 5 MiB | docs/08 "Sınırlar" |

`max_connections`: mağaza başına en çok 12 (PgBouncer 10 + doğrudan 2) ve üst panel, provisioner, yedek için ~30: kural **≥ 12 × mağaza + 30**. 100, ~5 mağazaya yeter; daha fazlasında `PG_MAX_CONNECTIONS` ve `PG_MEM_LIMIT` birlikte büyür.

Sınırların toplamı (ortak servisler ~3,8 GB + nginx, bir mağaza ~1,2 GB + vitrin, komut sürerken +1,5 GB) 8 GB'a sığar; boşta toplam ~0,8 GB.

## Redis bellek

Ortak Redis kilitleri, oturumları, hız sınırı sayaçlarını ve önbelleği tutar; hepsi TTL taşır. `volatile-*` ya da `allkeys-*` atma politikası bir kilidi ya da oturumu önbellek kaydı kadar kolay atar (Redis ayırt edemez): sessizce düşen kilit iki işlemi aynı anda koşturur. Bu yüzden `noeviction`: sınırda yazma yüksek sesle hata verir (kilit 503, giriş başarısız). `used_memory` izlenir (`redis-cli --user qt-admin INFO memory`); %80'i geçerse `REDIS_MAXMEMORY` büyütülür.

## Kalan risk: Docker erişimi

Üst panel mağaza kapsayıcılarını Docker ile açar. Soketi doğrudan almaz; `docker-api` vekili (tecnativa/docker-socket-proxy) yalnız kapsayıcı, ağ, birim, imaj ve `info` uçlarını geçirir; `exec`, `build`, swarm, secret, eklenti ve sistem uçları kapalıdır (2026-11-30 denemesinde `docker exec` 403, `docker build` reddedildi). **Ama vekil istek gövdesine bakmaz:** üst paneli ele geçiren biri `--privileged` ya da `-v /:/host` ile kapsayıcı açabilir (denemede ikisi de geçti). Yani üst panel sunucuda hâlâ root'a eşittir. Daraltmanın yolları (sahip kararı): daemon'a gövdeye bakan bir yetkilendirme eklentisi (ör. OPA docker-authz: `Privileged`, host bağlama, host ağı/PID reddi) ya da mağazalar için ayrı bir rootless Docker daemon'u.

## TLS

Postgres, PgBouncer ve Redis bağlantıları ana makinedeki köprü ağlarında, TLS'siz (`CP_DOCKER_PG_TLS=off`, mağaza adreslerinde `sslmode=disable`). Bu trafiği görebilen ana makinede zaten root'tur. Veritabanı başka bir makineye taşınırsa TLS açılır.

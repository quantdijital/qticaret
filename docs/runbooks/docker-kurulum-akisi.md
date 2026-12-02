# Docker kurulum akışı: uçtan uca deneme

Üst panelin gerçek kurulum workflow'unu `CP_PROVISIONER=docker` ile deneme servislerinde koşturur:

1. mağaza kurulumu ve bütün adımları, sağlıklı açılış;
2. imzalı kanaldan plan belgesi, sahip daveti;
3. durdur/başlat, sürüm yükseltme;
4. kapatma ve kalıcı silme.

Adres yapısı adr/0091 eki 2026-12-02'dir: panel `<kod>.<PLATFORM_DOMAIN>`, yedek vitrin `<kod>-vitrin.<PLATFORM_DOMAIN>` (ya da `<kod>.<STOREFRONT_DOMAIN>`), kenarın yukarı akışları kodlu takma adlar `<kod>.k.<bölge>` ve `<kod>.v.<bölge>`. Bu değişiklikten önce kurulmuş bir deneme mağazasında bunlar yoktur (takma adlar kapsayıcı açılırken, origin'ler kurulumda depoya bir kez yazılır): silinip yeniden kurulur.

CI bunu koşamaz (Docker ister). Sunucuda ya da bir geliştirici makinesinde elle tekrarlanır. Kalıcı hiçbir şeye dokunmaz: her ad `qtd-` ile başlar ve sonda hepsi silinir. Canlı compose (`infra/docker/compose.prod.yml`) birleşince Postgres, PgBouncer ve Redis kısmı onunla değiştirilebilir.

Yardımcı dosyalar `docs/runbooks/docker-kurulum-akisi/` klasöründe:

| Dosya | Ne yapar |
|---|---|
| `platform.sh` | Ağı, Postgres'i ve platform rollerini, PgBouncer'ı (transaction kipi), `--aclfile`'lı ortak Redis'i kurar. |
| `ust-panel.sh` | Üst paneli `staging` kipinde ve docker provisioner'la çalıştırır. |
| `surucu.js` | Paket, mağaza kaydı, çalıştırmalar ve hedef sürümü üst panelin kendi kodundan yönetir. |

Sırlar ve üretilen dosyalar `$QT_DENEME_DIR`'de tutulur (varsayılan `~/qt-deneme`); depoya yazılmaz.

## Gerekenler
- Docker (BuildKit için `docker compose`), `openssl`.
- Yaklaşık 8 GB boş bellek: imaj derlemesi 6 GB'a kadar kullanır.
- Aynı makinede başka iş koşuyorsa derlemeyi tek tek yapın.

## 1. İmajlar

Deponun kökünde:

```bash
C=$(git rev-parse HEAD)
cat > /tmp/qtd-build.yml <<EOF
name: qtd-build
services:
  backend:
    image: qticaret-backend:deneme
    build: { context: $PWD, dockerfile: infra/docker/backend.Dockerfile, args: { QT_VERSION: 0.0.0, QT_COMMIT: $C } }
  web:
    image: qticaret-storefront:deneme
    build: { context: $PWD, dockerfile: infra/docker/storefront.Dockerfile, args: { QT_VERSION: 0.0.0, QT_COMMIT: $C } }
  cp:
    image: qticaret-control-plane:deneme
    build: { context: $PWD, dockerfile: infra/docker/control-plane.Dockerfile, args: { QT_VERSION: 0.0.0, QT_COMMIT: $C } }
EOF
docker compose -f /tmp/qtd-build.yml build backend
docker compose -f /tmp/qtd-build.yml build web
docker compose -f /tmp/qtd-build.yml build cp
```

- `QT_VERSION`, üst panelin sürümüyle aynı olmalı (`apps/control-plane/package.json`, bugün `0.0.0`). Yükseltme adımı, üst panelden yeni bir mağaza sürümünü reddeder (`release_ahead_of_control_plane`).
- Üst panel Dockerfile'ının `build` adımı `pnpm turbo run build` çalıştırır. pnpm 11 bu sırada bağımlılıkları yeniden denetler ve npm kayıt defterine 1444 paket için ayrı istek gönderir. Kayıt defteri yavaşken (2026-11-30) bu, yarım saat beklemeden sonra takıldı. Deneme kopyasında şu iki değişiklik sorunu çözdü:
  - `./node_modules/.bin/turbo run build`;
  - aynı `RUN`'a `pnpm_config_verify_deps_before_run=false`.

  Bu düzeltme infra işine bırakıldı.

## 2. Platform ve üst panel

```bash
cd docs/runbooks/docker-kurulum-akisi
./platform.sh              # qtd-net, qtd-pg, qtd-pgb, qtd-redis
./ust-panel.sh env         # $QT_DENEME_DIR/cp.env, ortak ayar dosyası, emanet anahtarı (age)
./ust-panel.sh migrate
./ust-panel.sh once ./src/scripts/keys.js signing-init
./ust-panel.sh once ./src/scripts/surucu.js package
./ust-panel.sh start       # qtd-cp (mağazalar plan belgesini buradan çeker)
```

Üst panel `staging` kipinde çalışır ve Docker soketini görür. Canlıda soket vekili (`docker-api`) kullanılır.

## 3. Kurulum

```bash
./ust-panel.sh once ./src/scripts/surucu.js record kahve-duragi   # kayıt + sahip + şirket bilgisi
./ust-panel.sh once ./src/scripts/surucu.js create kahve-duragi
```

Beklenen: her adım `succeeded` ya da `skipped`.
- `allocate` → `skipped {"port":null}`
- `api_url` → `http://s<no>.tenants.internal:9000`
- `plan_document` → `imported: applied` (plan-import stdin'den)
- `profile` → `filled: 4` (apply-profile stdin'den)
- `owner_invite` → `provisioning.mail_off` uyarısı: canlıda üst panelin e-posta yolu yok (aşağıda)
- `activate` → `status: active`

Denetimler:

```bash
NO=<mağaza no>
# Çalışan mağaza PgBouncer'dan bağlanır; Redis'e kendi kullanıcısıyla girer
docker inspect qt-s$NO-shared --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '^(DATABASE_URL|REDIS_URL|BACKEND_URL)=' | sed -E 's#://([^:]+):[^@]+@#://\1:***@#'
docker exec qtd-pg psql -U postgres -Atc "select usename, client_addr, count(*) from pg_stat_activity where usename like 'qt_tenant%' group by 1,2"
# İmzalı kanal: belge iletildi ve mağaza çekti
docker logs qtd-cp 2>&1 | grep -E 'cp.plan_pushes|/tenant-api/v1/plan' | tail -3
docker exec qtd-pg psql -U postgres -d qt_tenant_s$NO -Atc 'select serial from control_plane_plan'
# Ortak Redis'te mağaza kullanıcısının reddedilen komutu olmamalı
docker exec qtd-redis redis-cli --no-auth-warning --user qt-provisioner --pass "$(cat ~/qt-deneme/secrets/redis_admin)" ACL LOG 20
docker stats --no-stream | grep -E 'qt-s|qtd-'
# Vitrin: nginx'in yukarı akışı olan kodlu takma addan ana sayfa (mağazanın adı başlıkta)
KOD=kahve-duragi
docker run --rm --network qtd-net --entrypoint node qticaret-storefront:deneme -e "fetch('http://$KOD.v.tenants.internal:8000/',{headers:{host:'$KOD-vitrin.qticaret-ci.dev'}}).then(async r=>console.log(r.status,(await r.text()).match(/<title>([^<]*)/)[1]))"
# Kodlu takma adlar (adr/0091 eki 2026-12-02): backend <kod>.k.<bölge>, vitrin <kod>.v.<bölge>
docker inspect qt-s$NO-shared qt-s$NO-web --format '{{.Name}} {{range .NetworkSettings.Networks}}{{.Aliases}} {{end}}'
# Origin'ler: panel <kod>.<PLATFORM_DOMAIN>, vitrin <kod>-vitrin.<PLATFORM_DOMAIN> (STOREFRONT_DOMAIN yokken)
docker inspect qt-s$NO-shared --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '^(BACKEND_URL|ADMIN_CORS|AUTH_CORS|STORE_CORS|STOREFRONT_ORIGIN)='
```

## 4. Durdur, başlat, yükselt

```bash
./ust-panel.sh once ./src/scripts/surucu.js stop  kahve-duragi
./ust-panel.sh once ./src/scripts/surucu.js start kahve-duragi
```

Yükseltme için yeni imaj ve onu gösteren hedef sürüm gerekir. Yeni bir imaj yalnız etiketiyle yapılabilir:

```bash
C2=<yeni commit>
printf 'FROM qticaret-backend:deneme\nLABEL org.opencontainers.image.version="0.0.0" org.opencontainers.image.revision="%s"\n' $C2 | docker build -q -t qticaret-backend:deneme2 -
sed -i 's#^CP_DOCKER_IMAGE=.*#CP_DOCKER_IMAGE=qticaret-backend:deneme2#' ~/qt-deneme/cp.env
./ust-panel.sh once ./src/scripts/surucu.js target kahve-duragi 0.0.0 $C2
./ust-panel.sh once ./src/scripts/surucu.js upgrade kahve-duragi
```

Sıra: `release → backup → upgrade_stop (atlanır) → upgrade_migrate → upgrade_start → health → record_images`. Migration yeni imajla, eski kapsayıcılar çalışırken koşar; geçişin kesintisi `upgrade_start`'ın çıktısında (`down_ms`). Yeni imaj açılmazsa çalışma `provisioning.upgrade_rolled_back` ile biter ve mağaza önceki imajla çalışır (veritabanı geri yüklenmez; docs/08 "Kendiliğinden geri dönüş").

Mağaza başlatmada **kayıtlı** imajıyla açılır: `CP_DOCKER_IMAGE` değişse de yalnız yükseltme onu yeni imaja geçirir. Kayıt:

```bash
docker exec qtd-pg psql -U postgres -d qticaret_cp -c "select version, substr(backend_image_id,8,12), previous_version from provisioning_shop_image"
```

Önceki imaja dönmek (yalnız imaj; veri için `docs/runbooks/yedek-ve-geri-yukleme.md`):

```bash
./ust-panel.sh once ./src/scripts/surucu.js rollback kahve-duragi   # rollback_check → rollback_switch → health → record_images
```

Üst panelde aynısı: mağaza sayfası → "Sürüm ve yedek" → "Sürüm yükseltme" kartı → "Önceki imaja dön".

**Uçtan uca deneme (yükseltme, açılmayan imajda kendiliğinden dönüş, elle dönüş, kesinti ölçümü):** `guncelleme-deneme.sh` (bu klasörde) kendi `qt-f16upg-*` servislerini (nesne deposu TLS önüyle, e-posta ayarları dahil) kurar, sonunda siler; PASS/FAIL satırları ve `guncelleme-deneme.log` bırakır. Önce imajlar (betiğin başındaki açıklama). Ölçümler aşağıdaki tabloda.

## 5. Süre sınırı (komutun zaman aşımı)

Komut, bekleyeceği bir kilitle süresini aşmaya zorlanır. `invite-owner` 2 dakikalık sınırdadır; kapsayıcının içindeki `timeout` 105 saniyede durdurur.

```bash
docker exec -d qtd-pg psql -U postgres -d qt_tenant_s$NO -c 'BEGIN; LOCK TABLE "invite" IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(200); COMMIT;'
./ust-panel.sh once ./src/scripts/surucu.js invite kahve-duragi
docker ps -a --format '{{.Names}}' | grep -c "qt-s$NO-cmd"   # 0 olmalı
```

Beklenen:
- `resend_invite` yaklaşık 105 saniye sürer ve `provisioning.invite_failed` uyarısıyla biter;
- komut kapsayıcısı kalmaz.

Kilit bitmeden kapatma koşmayın: yedek (`pg_dump`) de bekler (aşağıda).

## 6. Kapat ve kalıcı sil

```bash
./ust-panel.sh once ./src/scripts/surucu.js close kahve-duragi    # backup → order_count → close_stop → close_finish
# Saklama süresi on yıl; denemede geçmiş sayılır:
docker exec qtd-pg psql -U postgres -d qticaret_cp -c "update tenant set retain_until = now() - interval '1 day' where slug='kahve-duragi'"
./ust-panel.sh once ./src/scripts/surucu.js purge kahve-duragi
```

Sonra mağazadan hiçbir şey kalmamalı:

```bash
docker ps -a --format '{{.Names}}' | grep -c qt-s$NO
docker volume ls -q | grep -c s$NO
docker exec qtd-pg psql -U postgres -Atc "select datname from pg_database where datname like 'qt_tenant%'; select rolname from pg_roles where rolname like 'qt_tenant%'"
docker exec qtd-redis redis-cli --no-auth-warning --user qt-provisioner --pass "$(cat ~/qt-deneme/secrets/redis_admin)" ACL GETUSER qt-s$NO
```

Beklenen: kapsayıcı, birim ve veritabanı 0; rol yok; Redis kullanıcısı boş döner.

Ortak Redis'te kalan `qt:cp-nonce:…` anahtarları üst panelindir ve süreleri dolunca kendiliğinden silinir.

## 7. Temizlik

```bash
docker rm -f $(docker ps -aq --filter name=qtd-) $(docker ps -aq --filter name=qt-s) 2>/dev/null
docker volume rm qtd-pgdata qtd-redisdata qtd-cpstate
docker network rm qtd-net
docker rmi qticaret-backend:deneme qticaret-backend:deneme2 qticaret-storefront:deneme qticaret-control-plane:deneme
rm -rf ~/qt-deneme
```

## Ölçümler (2026-11-30, 20 çekirdek / 30 GB, tek süreçli mağaza)

| | Süre |
|---|---|
| Kurulum (`create`), toplam | 43–44 sn (vitrinle 2026-12-01: 50,8 sn) |
| — `migrate` | 14 sn |
| — `bootstrap` | 11 sn |
| — `profile`, `sector_pack`, `plan_document`, `owner_invite` (komut başına) | 3,5 sn |
| — `health` | 4,1 sn |
| Durdurma | 0,4 sn |
| Başlatma + sağlık | 4,5 sn (vitrinle: 9,6–9,9 sn; anahtar komutu + backend + vitrin) |
| Yükseltme | 15,8 sn (`migrate` 10 sn) |
| Yükseltme, imajla (2026-12-01, `guncelleme-deneme.sh`) | 22,4 sn (`upgrade_migrate` 10,3 sn eski sürüm çalışırken, geçiş 9,6 sn); kesinti backend 4,2 sn, vitrin 5,0 sn (`down_ms` 5863) |
| Açılmayan imaj → kendiliğinden dönüş | 206,9 sn; kesinti ~189 sn (backend sağlık beklemesi 180 sn + eski imajın açılışı) |
| Elle geri alma (önceki imaja) | 11,8 sn; kesinti backend 4,2 sn, vitrin 5,0 sn (`down_ms` 5923) |
| Aynı deneme, mağaza başına iki rolle (#639: sahip rolüyle migration, PgBouncer'dan çalışma rolü, bekçi açık; 2026-12-02, 32/32) | yükseltme 23,3 sn, kesinti 4,2 / 4,9 sn; açılmayan imaj 210,4 sn (~191 sn kesinti); elle geri alma 11,9 sn, kesinti 3,7 / 5,5 sn |
| Kapatma (kilitsiz) | 4,4 sn |
| Kalıcı silme | 0,5 sn |

Boşta bellek: mağaza backend'i 392 MiB, vitrin ~81 MiB (50 ana sayfa isteğinden sonra 105 MiB, ortanca 22 ms), mağazanın olay Redis'i 6 MiB, üst panel 233 MiB, ortak Redis 5 MiB, PgBouncer 2 MiB, Postgres 135 MiB.

## Bilinen eksikler (denemede görülen)

- **Davet e-postası:** canlı ve staging'de üst panelin e-posta yolu yok (`EMAIL_TRANSPORT` yalnız mailpit'i ve yalnız geliştirmede kabul ediyor). Bu yüzden davet oluşur ama postalanmaz (`provisioning.mail_off`). Kurumsal e-posta işiyle (docs/27) kapanır.
- **Yedekte kilit bekleme sınırı yok:** `infra/backup/backup.sh` içindeki `pg_dump`, tablo kilidi bitene kadar sınırsız bekledi (denemede 237 sn). `--lock-wait-timeout` eklenmesi infra işine bırakıldı.
- **`remove` türü denenmedi:** hiç canlıya çıkmamış kurulumun kaldırılması bu akışta koşmadı. `purge` ile aynı adımları kullanıyor ve o koştu.

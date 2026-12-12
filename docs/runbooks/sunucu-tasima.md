# Sunucu taşıma

> Bütün platformu (ortak servisler + mağazalar) bir sunucudan diğerine taşır. Tek mağazayı başka sunucuya almak için "Tek mağaza" bölümü. Kurulum: `infra/docker/README.md`; yedek: `yedek-ve-geri-yukleme.md`. Prova: `tatbikatlar/2026-11-30-sunucu-tasima-ve-geri-yukleme.md`.

Komutlarda: `C="docker compose -f /opt/qticaret/infra/docker/compose.prod.yml --env-file /etc/qticaret/compose.env"`, eski sunucu `eski`, yeni sunucu `yeni` (SSH adları).

## Ne taşınır

| Ne | Nerede | Nasıl |
| --- | --- | --- |
| Bütün veritabanları (mağazalar, `qticaret_cp`), roller ve şifreleri | `qt-postgres-data` birimi | birim arşivi (ana yol); ayrıca son mantıksal yedekler (geri dönüş) |
| Dosyalar (görseller, faturalar, etiketler) | `qt-seaweedfs-data` | birim arşivi |
| Üst panelin durumu: mağazaların sır depoları (`shops/<no>/.env`, 0600), yedekler, alıcı listesi | `qt-control-plane-state` | birim arşivi. **Sır içerir:** yalnız şifreli kanalla, arşiv taşımadan sonra silinir |
| Mağazaların olay Redis'leri (kuyruktaki olaylar, uzun workflow'lar) | `qt-s<no>-redis-data` | birim arşivi (mağazalar durduktan sonra) |
| Ortak Redis (oturumlar, kilitler, ACL kullanıcıları) | `qt-redis-data` | birim arşivi; taşınmazsa yalnız oturumlar düşer (yeniden giriş) |
| Şifre dosyaları, `compose.env`, `control-plane.env`, nginx dosyaları (sertifikalar, `cp-allow.conf`; özel alan adı haritaları üst panelin `edge-maps` biriminde, kendisi yeniden yazar), `backup.env` | `/etc/qticaret/` | `rsync -a` (root, 0700 klasör) |
| Statik derlemeler | `/opt/qticaret/web` | yeniden derlenir ya da `rsync` |
| İmajlar | Docker | özetiyle aynı imaj: kayıt defterinden `docker pull`, yoksa `docker save … \| ssh yeni docker load` |
| Yedek şifre anahtarları (age gizli anahtarları) | çevrimdışı | **taşınmaz**; sunucularda yalnız açık anahtar (`recipients.txt`) |
| DNS | DNS sağlayıcısı / Cloudflare | son adımda kayıtlar yeni IP'ye |

`nginx-temp` birimi taşınmaz.

## Önceden (kesintisiz)

1. **DNS TTL:** taşımadan en az 24 saat önce platform alan adının ve bağlı özel alan adlarının kayıtları 300 sn'ye çekilir (Cloudflare proxy açıksa gerekmez: IP değişikliği anında yayılır).
2. **Yeni sunucu:** Docker Engine + compose eklentisi; depo aynı commit'te `/opt/qticaret`; güvenlik duvarı birimi (Docker'dan önce):
   ```sh
   sudo install -m 0755 infra/docker/firewall/docker-user.sh /usr/local/sbin/qt-docker-user
   sudo install -m 0644 infra/docker/firewall/qt-docker-user.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now qt-docker-user
   ```
3. **İmajlar** yeni sunucuya (yukarıdaki tablo); `docker image ls --digests` ile özetler eskisiyle karşılaştırılır.
4. **Ayarlar:** `sudo rsync -a --rsync-path="sudo rsync" /etc/qticaret/ yeni:/etc/qticaret/`.
5. **Prova:** son gecenin yedeğinden bir mağaza yeni sunucuda boş veritabanına yüklenir (aşağıda "Tek mağaza"); başarısızsa taşıma ertelenir.

## Kesinti (ölçülen: 32 MB'lık bir mağazayla arşiv 13 sn, açma + açılış 32 sn; asıl süre aktarımdır)

Beklenen kesinti: birimlerin boyutu ÷ iki sunucu arasındaki hız + ~5 dk. İlk mağaza için 15–30 dk planlanır. Vitrinler bu sürede "Mağaza bulunamadı" sayfasını gösterir.

1. **Bakım:** mağazaları durdur (olay Redis'leri kalsın, kuyruk boşalsın):
   ```sh
   eski$ docker ps --filter label=com.quantticaret.managed-by --format '{{.Names}}' | grep -v -- '-redis$' | xargs -r docker stop -t 30
   eski$ sleep 60; docker ps --filter label=com.quantticaret.managed-by --format '{{.Names}}' | xargs -r docker stop
   eski$ $C stop
   ```
2. **Son mantıksal yedek** (geri dönüş ve doğrulama için; ortak servisler kısa süre yeniden açılır): `$C start postgres control-plane && sudo /opt/qticaret/infra/backup/scheduled-backup.sh && $C stop`.
3. **Birimleri arşivle** (her biri tek dosya, izinleriyle):
   ```sh
   eski$ mkdir -m 0700 /root/tasima
   eski$ for v in $(docker volume ls -q | grep -E '^qt-(postgres-data|seaweedfs-data|redis-data|control-plane-state)$|^qt-s[0-9]+-redis-data$'); do
           docker run --rm -v "$v":/v:ro -v /root/tasima:/out alpine:3.22 tar -C /v -czpf "/out/$v.tgz" .
         done
   eski$ (cd /root/tasima && sha256sum *.tgz > SHA256SUMS)
   eski$ rsync -a /root/tasima/ yeni:/root/tasima/
   ```
4. **Yeni sunucuda aç:**
   ```sh
   yeni$ cd /root/tasima && sha256sum -c SHA256SUMS
   yeni$ for f in *.tgz; do v=${f%.tgz}; docker volume create "$v" > /dev/null
           docker run --rm -v "$v":/v -v /root/tasima:/in:ro alpine:3.22 tar -C /v -xzpf "/in/$f"; done
   yeni$ $C up -d --wait
   ```
5. **Mağazaları üst panelden başlat** (kapsayıcılar taşınmaz, yeniden kurulur; ağlar yeni sunucunun): her mağaza için üst panelde mağaza sayfası > Başlat, ya da `$C exec control-plane medusa exec ./src/scripts/tenant.js start <slug>`.
6. **Doğrula** (aşağıdaki liste), sonra **DNS** kayıtlarını yeni IP'ye çevir (Cloudflare'de A kayıtları; özel alan adlarında mağazanın kendi DNS'i).
7. **Sırları temizle:** `rm -rf /root/tasima` iki sunucuda (arşivler mağaza sırlarını taşır). Eski sunucu geri dönüş için 7 gün kapalı bekler, sonra birimleri silinir.

## Doğrulama listesi

- [ ] `$C ps`: bütün servisler `healthy`; `qt-docker-user --print` kuralları gösteriyor.
- [ ] Her mağaza: `https://<kod>.<domain>/health` 200; panelde giriş; son sipariş listede; yedek vitrin adı (`<kod>.<vitrin-alan-adı>` ya da `<kod>-vitrin.<domain>`) açılıyor. Kapsayıcılar yeni sunucuda provisioner'ın başlatmasıyla açılır; numaralı ve kodlu takma adlar (`s<no>.<bölge>`, `<kod>.k.<bölge>`, `s<no>-web.<bölge>`, `<kod>.v.<bölge>`) onunla gelir.
- [ ] Vitrin ana sayfası ve bir ürün sayfası; bir görsel `files.<domain>`'den geliyor.
- [ ] Panelde bir görsel yükleme (depoya yazma) çalışıyor.
- [ ] Üst panel: mağazaların sürümü ve son itme/çekme durumu; `cp-plan-reconcile` hatasız.
- [ ] Bir mağazada `credentials:keys status` 0 ile çıkıyor (sağlayıcı anahtarları açılıyor).
- [ ] Ödeme sağlayıcısının bildirimi (PayTR/iyzico test işlemi) yeni sunucuya ulaşıyor.
- [ ] `systemctl list-timers qt-backup.timer` kurulu; ilk gece yedeği alındı, ikinci kopyaya gitti.
- [ ] Sertifika bitiş tarihleri (joker ve özel alan adları) 14 günden uzak; yenileme işi yeni sunucuda.

## Geri dönüş

DNS çevrilmeden önce: yeni sunucu durdurulur, eski sunucuda `$C up -d` ve mağazalar üst panelden başlatılır. Hiçbir veri kaybolmaz (eski birimlere dokunulmadı).

DNS çevrildikten sonra (yeni sunucuda sipariş alındıysa): eski sunucuya dönmek o arada yazılanı kaybettirir. Önce yeni sunucuda bakım + yedek, sonra aynı taşıma yeni → eski yönünde yapılır.

## Tek mağaza (mantıksal yedekle)

Bir mağazayı başka sunucuya almak ya da bir mağazayı yedekten döndürmek için (birim arşivi bütün mağazaları taşır):

1. Hedef sunucuda mağazanın rolü ve veritabanı **şifresi korunarak** açılır. Eski sunucudan rol satırı (SCRAM doğrulayıcısıyla) alınır ve uygulanır:
   ```sh
   eski$ $C exec -T -u postgres postgres pg_dumpall --roles-only | grep -E '^(CREATE|ALTER) ROLE qt_tenant_s<no>[ ;]' > rol.sql
   yeni$ $C exec -T -u postgres postgres psql -v ON_ERROR_STOP=1 < rol.sql
   yeni$ $C exec -T -u postgres postgres psql -v ON_ERROR_STOP=1 -c 'CREATE DATABASE qt_tenant_s<no> OWNER qt_tenant_s<no> TEMPLATE template0' \
           -c 'REVOKE ALL ON DATABASE qt_tenant_s<no> FROM PUBLIC' -c 'GRANT CONNECT, TEMPORARY ON DATABASE qt_tenant_s<no> TO qt_tenant_s<no>' \
           -c "COMMENT ON DATABASE qt_tenant_s<no> IS '<ten_…>'" -c "COMMENT ON ROLE qt_tenant_s<no> IS '<ten_…>'" \
           -c 'GRANT qt_tenant_s<no> TO qt_provisioner WITH ADMIN TRUE, INHERIT TRUE, SET TRUE'
   ```
   Son satır provisioner'ın mağazayı yönetip yedekleyebilmesi içindir (rolü provisioner açsaydı kendiliğinden olurdu).
2. Yedek ve **çevrimdışı gizli anahtar** geçici olarak üst panel kapsayıcısının `/tmp`'sine alınır (kök salt okunur; `/tmp` bellekte):
   ```sh
   for f in <yedek>.manifest.json <yedek>.dump.age anahtar.key; do $C exec -T control-plane sh -c "umask 077; mkdir -p /tmp/geri; cat > /tmp/geri/$f" < "$f"; done
   ```
3. **Mağazanın kendi rolüyle** geri yükle (döküm içindeki hiçbir kod yönetici yetkisiyle çalışmaz):
   ```sh
   PGPASSWORD=$(cat /etc/qticaret/secrets/pg_provisioner_password) $C exec -T -e PGHOST=postgres -e PGUSER=qt_provisioner -e PGPASSWORD \
     control-plane bash /app/infra/backup/restore.sh --manifest /tmp/geri/<yedek>.manifest.json \
     --identity /tmp/geri/anahtar.key --target-db qt_tenant_s<no> --role qt_tenant_s<no> --strict
   $C exec -T control-plane rm -rf /tmp/geri
   ```
4. Mağazanın sır deposu (`shops/<no>/.env`) hedef üst panelin birimine kopyalanır (ya da emanetten, `docs/08` "Emanet"), sonra mağaza üst panelden başlatılır.

Yedek, sunucunun ana sürümüyle aynı `pg_dump` ile alınır (üst panel imajı `PG_MAJOR`); 17'nin dökümü 16 sunucuya yüklenmez.

## Zamanlanmış yedek

```sh
sudo install -m 0600 infra/backup/systemd/backup.env.example /etc/qticaret/backup.env   # düzelt
sudo install -m 0644 infra/backup/systemd/qt-backup.service infra/backup/systemd/qt-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now qt-backup.timer
$C cp recipients.txt control-plane:/var/lib/qt-control-plane/recipients.txt   # yalnız açık anahtarlar
```

Her gece 03:30: her mağaza ve `qticaret_cp` (`infra/backup/scheduled-backup.sh`), 35 gün + her ayın ilk yedeği 12 ay. **İkinci kopya** (adr/0003 soru 5, sahip kararı bekliyor): `QT_OFFSITE_CMD` bir betik çalıştırır (ör. Türkiye'de bir S3 uyumlu depoya `rclone sync`); yedekler şifreli olduğu için hedefin kendisi veriyi göremez. Nesne deposu (`qt-seaweedfs-data`) bu yedeğe girmez: haftada bir birim arşivi aynı yere ya da deponun kendi kopyalama özelliği (F16.8).

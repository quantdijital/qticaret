# infra/deploy

Canlı sunucuya yayın (sahip kararı 2026-12-11: imajlar ve paneller sahibin Mac'inde derlenir; Mac kapalıysa sunucuda derleme yedek yol olarak kalır). Mağazalar burada yükseltilmez; her mağazanın yükseltmesi (yedek → migrate → başlat, kendiliğinden geri döner) üst panelden ayrı yapılır.

| Dosya         | Nerede çalışır                       | Ne                                                                                                                                                                                                                      |
| ------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qt-yayinla`  | Mac (Apple Silicon, Docker Desktop)  | `origin/main`'den üç imajı (`linux/amd64`) ve iki paneli derler, imajları ssh tüneliyle sunucunun registry'sine iter, panelleri `/var/tmp/qt-web-<sürüm>`'e yükler, sonunda sunucuda `qt-guncelle --images` çağırır |
| `qt-guncelle` | sunucu, `/usr/local/bin/qt-guncelle` | `main`'e ff, imaj özetlerini env dosyalarına yazar, üst paneli durdurur, migrate eder, başlatır, nginx'i yeniler, panelleri koyar. `--images` kipinde derlemez; kipsiz hâli sunucuda derler (yedek yol)              |
| `qt-web-derle`| sunucu, `/usr/local/bin/qt-web-derle`| Panelleri `QT_WEB_DIR`'e atomik koyar. `--web-from <dizin>`: Mac'ten gelen derlemeyi koyar; kipsiz: sunucuda derler                                                                                                   |

## Yayın

Sürüm `YIL.AYGÜN.SIRA` (ör. `2026.1211.0`); üç imaj aynı sürüm ve aynı commit'le derlenir.

```sh
# Mac'te, deponun herhangi bir worktree'sinden (çalışma ağacına dokunmaz)
infra/deploy/qt-yayinla 2026.1211.0
```

- Derleme `~/Library/Caches/qticaret-yayin/` altındaki iki ayrık worktree'de (`wt-img`, `wt-web`) olur; her seferinde `origin/main`'e alınır ve `node_modules` dışında temizlenir. Günlükler `logs/<sürüm>*.log`.
- Docker'ın derleme önbelleği Docker Desktop'ta kalıcıdır (`docker builder prune` siler); ikinci derleme yalnız değişen katmanları yeniden yapar.
- Registry yalnız sunucuda dinler (`127.0.0.1:5000`, GHCR kullanılmaz). İtme `ssh -L 127.0.0.1:5055:127.0.0.1:5000` tüneliyle yapılır; tünel betik sonunda kapanır. macOS'ta 5000'i AirPlay Alıcısı tutar, bu yüzden yerel port 5055 (`QT_REG_PORT`).
- Docker Desktop'ın daemon'u bir sanal makinededir: onun `localhost`'u Mac değildir, `docker push localhost:5055/…` zaman aşımına düşer (2026-12-11 denendi). Sanal makine Mac'in 127.0.0.1'ine `host.docker.internal` adıyla ulaşır; itmeyi BuildKit kendisi yapar (`--output type=image,name=host.docker.internal:5055/qticaret-<ad>:<sürüm>,push=true,registry.insecure=true`), bu yüzden Docker Desktop'ta `insecure-registries` ayarı gerekmez. Registry'de ad yine `qticaret-<ad>:<sürüm>`'dür. Yerel kopya `qticaret-<ad>:<sürüm>` adıyla kalır (eskiler `docker image prune` ile silinebilir).
- Paneller imajlarla aynı anda arka planda derlenir; `VITE_*` değerleri `qt-web-derle` ile aynıdır, alan adı sunucunun `/etc/qticaret/compose.env`'indeki `QT_DOMAIN`'dir (ssh ile okunur, başka değer okunmaz).
- `--images-only`: yalnız derle ve it (paneller yok, canlıya dokunmaz; deneme için). `--no-deploy`: imajları it, panelleri `/var/tmp/qt-web-<sürüm>`'e yükle, `qt-guncelle`'yi çağırma (sunucuda koşulacak komutu yazar). `--server-web`: panelleri sunucu derlesin.
- Ortam: `QT_SSH_HOST` (`etic`), `QT_REG_PORT` (`5055`), `QT_YAYIN_DIR`.

**Ölçüm (2026-12-11, M-serisi Mac 10 çekirdek / 24 GB, Docker Desktop 8 GB, Rosetta; `origin/main` 4536378):**

| Adım                         | Mac, boş önbellek | Mac, önbellekli (aynı commit) | Sunucuda (4 çekirdek)       |
| ---------------------------- | ----------------- | ----------------------------- | --------------------------- |
| backend imajı                | 180 sn            | 1 sn                          | 393 sn                      |
| storefront imajı             | 78 sn             | 2 sn                          | 106 sn                      |
| control-plane imajı          | 141 sn            | 2 sn                          | 196 sn                      |
| itme (tünel)                 | —                 | 56 + 3 + 30 sn                | —                           |
| paneller (imajlarla paralel) | 49 sn             | —                             | ~3 dk                       |
| panel yükleme (rsync)        | 3 sn              | —                             | —                           |

İtme süresi değişen katmanlara bağlıdır: Node tabanı registry'de zaten olduğundan yalnız uygulama katmanları gider. Önbellekli derleme yeni commit'te değişen katmanları yeniden yapar (çoğunlukla `pnpm install` sonrası). Sunucuda kalan iş `qt-guncelle --images`: çekme + üst panelin migration'ı + yeniden başlatma.

Mac kapalıysa sunucuda, eskisi gibi:

```sh
qt-guncelle 2026.1211.0
```

## Mac'te gerekenler

- Docker Desktop açık; amd64 öykünmesi için Ayarlar → General → "Use Rosetta for x86_64/amd64 emulation on Apple Silicon" açık (Rosetta yoksa QEMU'ya düşer, derleme belirgin yavaşlar). Docker Desktop'a en az 8 GB bellek.
- `ssh etic` parolasız, sunucuda `sudo` parolasız (env dosyalarından `QT_DOMAIN` okumak için).
- Paneller için node 24 ve pnpm (varsayılan node 24 değilse `fnm exec --using=24`).

## Sunucuya kurulum

Betikler depodan kurulur (sunucudaki `/opt/qticaret` çalışma ağacından değil, Mac'ten gönderilerek de olur):

```sh
scp infra/deploy/qt-guncelle infra/deploy/qt-web-derle etic:/tmp/
ssh etic 'sudo install -m 755 /tmp/qt-guncelle /tmp/qt-web-derle /usr/local/bin/ && rm /tmp/qt-guncelle /tmp/qt-web-derle'
```

`--images` kipi `--commit <sha>` ile sunucunun `main`'ini imajların derlendiği commit'e alır (compose dosyası ve nginx şablonları oradan okunur); `main` o commit'i geçmişse durur. Sunucu imajı registry'deki etiketin özetiyle çeker ve imajın `org.opencontainers.image.version`/`revision` etiketlerini sürüm ve commit'le karşılaştırır; tutmazsa env dosyalarına dokunmadan durur.

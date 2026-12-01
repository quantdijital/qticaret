# infra/nginx

Platformun tek kenar sunucusu (adr/0091 §3, docs/04, docs/25 A4). `infra/docker/compose.prod.yml`'deki `nginx` servisi bu klasörü kullanır. Alan adı tek değişkendir: `QT_DOMAIN` (örneklerde `platform.example`).

| Ad | Ne | Nereye |
| --- | --- | --- |
| `cp.<domain>` (`QT_CP_HOST`) | Üst panel (statik) + API'si (`/auth`, `/admin/cp`, `/health`, `/hooks/ses*`) | `/srv/web/cp-panel`, `control-plane:9100`; yalnız `cp-allow.conf`'taki adresler (SES kancası hariç) |
| `panel.<domain>` | Giriş kapısı: `/` → `/shop-entry` | Üst panel derlemesinin yalnız `/shop-entry` sayfası ve `assets/`; başka ekran ve API yok |
| `<no>.panel.<domain>` | Mağaza paneli | Kök: ortak panel derlemesi (`/srv/web/panel`); `/admin`, `/auth`, `/store`, `/static`, `/health`, `/google`, `/hooks`, `/.well-known/security.txt` → `s<no>.<bölge>:9000` |
| `<no>.shop.<domain>` | Mağazanın platform vitrin adı | `s<no>-web.<bölge>:8000`; özel alan adı bağlıysa 301 |
| Mağazanın kendi alan adı | Vitrin | `domains.map`'teki mağazanın vitrini |
| `files.<domain>` | Nesne deposu (ayrı origin) | `seaweedfs:8333`; dışarıdan yalnız GET/HEAD |
| Diğer her ad | — | http: bağlantı kapatılır (444); https: el sıkışma olmaz |

## Karar: tek joker sunucu + Docker DNS, mağaza başına dosya yok

Mağaza numarası adın kendisinden okunur (`map $host`), backend adı ondan kurulur (`s<no>.<bölge>`) ve istek anında Docker'ın DNS'inden çözülür (`resolver 127.0.0.11`). Yeni mağaza için nginx'e dokunulmaz, yeniden yüklenmez. Olmayan ya da durmuş mağazanın adı çözülmez: panel sayfası istenmeden önce mağazanın `/health`'i yoklanır (`auth_request`), cevap yoksa "Mağaza bulunamadı" sayfası (404), API yollarında 503 JSON. ADR'deki "provisioner nginx haritası yazar" ihtiyacı böylece ortadan kalkar.

Dosya yalnız **özel alan adı** için gerekir, çünkü onun adı numarayı taşımaz ve kendi sertifikası vardır: `domains.map` (`mylarte.com 482913;`), `primary.map` (`482913 mylarte.com;`, platform vitrin adı buraya 301 verir) ve `tls/custom/<alan-adı>.crt|.key`. Alan adı bağlanınca (seyrek) `nginx -s reload` (bağlantıları düşürmez).

## Sunucudaki dosyalar (`QT_CONFIG_DIR/nginx`, salt okunur bağlanır)

```
tls/platform.crt, tls/platform.key        joker sertifika (aşağıda)
tls/custom/<alan-adı>.crt|.key            bağlı özel alan adları
domains.map, primary.map                  boş olabilir
cp-allow.conf                             ör. "allow 203.0.113.10;" (boşsa üst panel kimseye açılmaz)
```

Üç dosya da var olmalıdır (boş olabilir); biri eksikse nginx açılmaz. `domains.map` ve `primary.map`'e satır yazan (bugün elle, ileride üst panel) yalnız doğrulanmış değer yazar: alan adı küçük harf punycode `^[a-z0-9-]+(\.[a-z0-9-]+)+$`, Mağaza No `^[1-9][0-9]{5,6}$`; sonra `nginx -t`, başarısızsa geri alınır (bu dosyalar nginx yapılandırmasıdır: `;`, `}` ya da `$` taşıyan bir değer yapılandırmaya kod ekler).

Statik derlemeler `QT_WEB_DIR`'de: `panel/` (`pnpm --filter panel build` çıktısı) ve `cp-panel/` (`VITE_SHOP_PANEL_URL_TEMPLATE=https://{shop_no}.panel.<domain> pnpm --filter control-plane-panel build`).

## Sertifika (sahada; burada denenemez)

Joker sertifika tek dosyada şu adları taşır: `<domain>`, `*.<domain>`, `*.panel.<domain>`, `*.shop.<domain>` (bir joker yalnız bir seviyeyi kapsar). Joker için yalnız DNS-01 olur:

```sh
certbot certonly --dns-cloudflare --dns-cloudflare-credentials /etc/qticaret/cloudflare.ini \
  -d platform.example -d '*.platform.example' -d '*.panel.platform.example' -d '*.shop.platform.example'
```

Cloudflare API belirteci yalnız o bölgenin DNS düzenleme yetkisiyle açılır. Yenilemeden sonra dosyalar `tls/`'ye kopyalanır ve `nginx -s reload`. Cloudflare önde ve "Full (strict)" ise Cloudflare Origin CA sertifikası da kullanılabilir (yalnız Cloudflare'in tanıdığı bir sertifikadır; Cloudflare kapatılırsa tarayıcılar reddeder).

Özel alan adının sertifikası HTTP-01 ile alınır: alan adı sunucuyu gösterince `certbot certonly --webroot -w $QT_ACME_DIR -d mylarte.com`; nginx `/.well-known/acme-challenge/`'ı yalnız `domains.map`'teki adlar için sunar.

## Cloudflare ve ziyaretçi adresi

`snippets/realip-cloudflare.conf`: `CF-Connecting-IP`'ye yalnız Cloudflare'in adreslerinden gelen bağlantıda güvenilir; ondan sonra `$remote_addr` ziyaretçidir. Yukarı akışa giden `X-Forwarded-For` **yazılır, eklenmez**: yalnız bu adres. Ziyaretçinin gönderdiği `X-Forwarded-For`, `CF-Connecting-IP`, `Forwarded` ve `X-Qt-Client-*` silinir. Bu yüzden:

- backend: `trust proxy = 1` olduğu gibi doğru; **`TRUST_CF_CONNECTING_IP` kapalı kalır** (başlık zaten silinir),
- vitrin: `STOREFRONT_TRUSTED_PROXY_HOPS=1`,
- liste ayda bir ve canlıya çıkmadan önce `cloudflare-ips.sh` ile yenilenir (bu ortamdan Cloudflare'e erişilemediği için 2026-11-30'da canlı listeyle karşılaştırılamadı).

Kaynağı yalnız Cloudflare'e açmak (güvenlik duvarında 443'ü Cloudflare aralıklarına daraltmak) ancak bütün özel alan adları da Cloudflare'in arkasındaysa olur; değilse doğrudan gelen ziyaretçi kesilir. Sahip kararı.

## Başlıklar, sınırlar

- Panel: HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'` ve panel CSP'si (Turnstile; tema düzenleyicinin önizlemesi için mağazanın vitrin adları `frame-src`'de). Backend yanıtlarında uygulamanın başlıkları gizlenip tek kopya yazılır, Medusa'nın kendi 401'i de alır.
- Depo: `nosniff`, `default-src 'none'; style-src 'unsafe-inline'; sandbox`, HTML/XML/JS `attachment`, imzalı bağlantıda `private, no-store`; liste ve yazma yalnız platform ağından. SVG `<img>` içinde görünür, doğrudan açılınca kum havuzunda.
- Gövde: varsayılan 2 MB; `/admin/uploads` 26 MB, ürün videosu 53 MB, WordPress paketi 51 MB, müşteri içe aktarma 26 MB, katalog / Search Console / fatura PDF'i 11 MB (uygulamanın sınırları + pay; akışla iletilir, uygulama keser). Sıkıştırılmış istek gövdesi 415.
- Hız: adres başına saniyede 10 istek (anlık 100–200), giriş kapısında 2; `/hooks` (ödeme, kargo, fatura sağlayıcıları bütün mağazalara aynı adresten gelir) adres + ad başına 50.
- Log: sorgu dizgisi yazılmaz (imzalı bağlantılar, belirteçler), önizleme ve ödeme bağlantısı belirteçleri (`/onizleme/`, `/ode/`, `/en/preview/`, `/en/pay/`) maskelenir. Hata logu yalnız `crit` (daha alt düzeyler istek satırını sorgusuyla yazar); yukarı akış hataları erişim logunun `upstream_status` alanında.
- Kodlanmış eğik çizgi ya da nokta (`%2F`, `%5C`, `%2E`) taşıyan yol panelde ve üst panelde 400: nginx'in yol eşleşmesiyle uygulamanın gördüğü yol ayrışmasın (üst panelin SES kancasının `allow all`'ı başka yola taşınamaz; kancaya giden yol sabit yazılır).
- Bellek: yanıtlar diske ya da belleğe biriktirilmez (`proxy_max_temp_file_size 0`, depoda `proxy_buffering off`); büyük gövdeler akışla geçer, kalanlar diskteki `nginx-temp` biriminde.
- Depo: yazma/liste kararı bağlantının gerçek adresine bakar (`$realip_remote_addr`; köprü ağ geçidi ve `CF-Connecting-IP` sayılmaz); dışarıdan `response-*` parametreli istek 403.
- Özel bucket'lar: `snippets/files-private.conf` her mağazanın `qt-s<no>-private` bucket'ını listeler; dışarıdan yalnız imzalı bağlantıyla açılır (SeaweedFS de imzasız okumayı reddeder; ikinci duvar). Herkese açık `qt-s<no>-public` imzasız açılır (testte denendi).
- IAM API'si (`POST /`, S3 ile aynı port): yalnız üst panelin adresinden (`snippets/files-admins.conf`); mağazanın anahtarı kendine yeni anahtar yazamasın (SeaweedFS'in kendi kendine anahtar eylemleri).
- Kalan risk: `infra/docker/README.md` "Kalan risk: nesne deposu".

## Vitrin (eksik)

Mağaza başına vitrin süreci canlıda henüz kurulmuyor. Var olan: `next.config.ts`'de `output: "standalone"`. Eksik olan:

1. Vitrin imajı (Dockerfile): `STOREFRONT_THEME` ile `next build`, `.next/standalone` + `.next/static` + `public/` kopyası, root olmayan kullanıcı, sağlık denetimi.
2. Provisioner'da vitrin rolü: kapsayıcı `qt-s<no>-web`, platform ağında `s<no>-web.<bölge>` takma adı (nginx bu adı bekler), sınırlar.
3. Vitrinin backend'e erişimi: platform ağında mağazadan mağazaya trafik kapalı (vitrin ve backend ikisi de mağaza aralığında). Vitrin mağazanın kendi ağına (`qt-s<no>`) da girer ve backend'e oradan bağlanır (`MEDUSA_BACKEND_URL=http://qt-s<no>-shared:9000`).
4. Vitrinin canlı ortamı: `MEDUSA_BACKEND_URL`, `STOREFRONT_ORIGIN`, `STOREFRONT_PUBLISHABLE_KEY` (geliştirmedeki `/dev/storefront-key` canlıda yok), `STOREFRONT_IP_SECRET`, `STOREFRONT_TRUSTED_PROXY_HOPS=1`, `PAYMENT_FRAME_ORIGINS`, `PAYMENT_REDIRECT_ORIGINS`, `PANEL_ENTRY_URL`.

## Deneme

`test/test-nginx.sh`: nginx'i kendinden imzalı sertifikalar ve sahte yukarı akışlarla geçici bir kapsayıcıda açar, her adı ve yolu curl ile dener, sonra her şeyi siler. Yalnız Docker gerekir.

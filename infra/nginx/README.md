# infra/nginx

Platformun tek kenar sunucusu (adr/0091 §3 ve eki 2026-12-02, docs/04, docs/25 §2.1). `infra/docker/compose.prod.yml`'deki `nginx` servisi bu klasörü kullanır. Alan adları iki değişkendir: `QT_DOMAIN` (platform; örneklerde `platform.example`) ve `QT_STOREFRONT_DOMAIN` (yedek vitrinlerin ayrı kayıtlı alan adı; henüz seçilmedi, boş olabilir; örneklerde `storefront.example`). Üst paneldeki `PLATFORM_DOMAIN` ve `STOREFRONT_DOMAIN` ile aynı değerlerdir. Mağaza kodu üst paneldeki `slug`'dır (`packages/types` `shop-code.ts`).

| Ad | Ne | Nereye |
| --- | --- | --- |
| `cp.<domain>` (`QT_CP_HOST`) | Üst panel (statik) + API'si (`/auth`, `/admin/cp`, `/health`, `/hooks/ses*`, `/hooks/resend`, `/public/app-entry/*`) | `/srv/web/cp-panel`, `control-plane:9100`; yalnız `cp-allow.conf`'taki adresler (SES ve Resend kancaları, uygulama giriş kapısı hariç; Cloudflare Access öndeyse bu yollara bypass kuralı gerekir) |
| `panel.<domain>` | Yönlendirme sayfası: `/` → `/shop-entry` | Üst panel derlemesinin yalnız `/shop-entry` sayfası ve `assets/`; başka ekran ve API yok |
| `<kod>.<domain>` | Mağaza paneli | Kök: ortak panel derlemesi (`/srv/web/panel`); `/admin`, `/auth`, `/store`, `/static`, `/health`, `/google`, `/hooks`, `/.well-known/security.txt` → `<kod>.k.<bölge>:9000` |
| `<kod>-vitrin.<domain>` | Yedek vitrin, vitrin alan adı yokken (ara durum) | `<kod>.v.<bölge>:8000`; birincil özel alan adı varsa oraya, vitrin alan adı ayarlıysa `<kod>.<vitrin-alan-adı>`'na 301 |
| `<kod>.<vitrin-alan-adı>` | Yedek vitrin, `QT_STOREFRONT_DOMAIN` ayarlıyken | `<kod>.v.<bölge>:8000`; birincil özel alan adı varsa 301 |
| Mağazanın kendi alan adı (Cloudflare for SaaS'tan gelir) | Vitrin | `domains.map`'teki mağazanın vitrini: `s<no>-web.<bölge>:8000` |
| `files.<domain>` | Nesne deposu (ayrı origin) | `seaweedfs:8333`; dışarıdan yalnız GET/HEAD |
| `*.<domain>` altında başka ad | — | Kod biçimindeyse (`www`, `yanlis`) panel sunucusu: "Mağaza bulunamadı"; biçim dışı ya da daha derin ad (`a.b.<domain>`): 444 |
| Diğer her ad | — | http: bağlantı kapatılır (444); https: el sıkışma olmaz |

## Karar: tek joker sunucu + Docker DNS, mağaza başına dosya yok

Mağaza kodu adın ilk etiketinden okunur (tek `map $host`, `00-http`: önce `-vitrin` son eki, sonra kod; ikisi de mağaza kodunun deseniyle, `^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$`). Desene uymayan hiçbir etiket yukarı akış adına girmez; sunucu ayrıca adın tamamını yeniden karşılaştırır (daha derin ad, başka alan adı: 444). Yukarı akış adı koddan kurulur ve istek anında Docker'ın DNS'inden çözülür (`resolver 127.0.0.11`): provisioner her mağazanın backend'ine numaralı takma adın yanında `<kod>.k.<bölge>`, vitrinine `<kod>.v.<bölge>` takma adını verir (`apps/control-plane/src/lib/provisioning/docker/names.ts`). Düz `<kod>.<bölge>` değil: `s123456` geçerli bir koddur ve başka mağazanın `s<no>` adıyla çakışırdı. İç adlar (kapsayıcı, ağ, veritabanı, depo) numarada kalır. Yeni mağaza için nginx'e dokunulmaz, yeniden yüklenmez. Olmayan ya da durmuş mağazanın adı çözülmez: panel sayfası istenmeden önce mağazanın `/health`'i yoklanır (`auth_request`), cevap yoksa "Mağaza bulunamadı" sayfası (404), API yollarında 503 JSON.

Panel adları ve ara durumdaki `-vitrin` adları aynı jokere düşer (`*.<domain>`); bir ad iki joker sunucuya bölünemediği için tek sunucudur (`40-shop-panel`): `-vitrin` adı sunucu düzeyinde iç bir yola (`/_qt_vitrin/`, `internal`) yeniden yazılır ve vitrine ziyaretçinin gönderdiği istek (`$request_uri`) gider; logda ziyaretçinin yolu görünür. Sabit platform adları (`cp.`, `files.`, `panel.`) tam addır ve jokerden önce eşleşir; sonradan açılacak her platform adı (ör. `api.`) de tam adla tanımlanmalıdır, yoksa mağaza paneli sunucusu cevaplar ("mağaza bulunamadı").

**Vitrin alan adı** (`QT_STOREFRONT_DOMAIN`) ayarlıyken yedek vitrinlerin kendi joker sunucusu vardır (`50-storefront`, kendi sertifikası `tls/storefront.crt`); boşken bu dosya açılışta düşürülür (`entrypoint/40-qt-storefront-domain.sh`, nginx imajının `docker-entrypoint.d`'sinde). Ayarlıyken `<kod>-vitrin.<domain>` adı sunulmaz, `<kod>.<vitrin-alan-adı>`'na 301 verir (kalıcı taşıma; dizine girmiş adlar yeni adreslerine geçer). Değeri değiştirmek üst panelde `STOREFRONT_DOMAIN`'i de değiştirmektir; var olan mağazaların depolarındaki `STORE_CORS`/`STOREFRONT_ORIGIN` yeniden yazılmadan eski adda kalır (docs/08).

Dosya yalnız **özel alan adı** için gerekir, çünkü onun adı mağazayı taşımaz: `domains.map` (alan adı → Mağaza No, `www.mylarte.com 482913;`: vitrini numaralı takma addan, `s<no>-web.<bölge>`) ve `primary.map` (mağaza kodu → birincil alan adı, `mylarte www.mylarte.com;`: yedek vitrin adı buraya 301 verir, panelin `frame-src`'si onu da sayar; host kodu taşıdığı için koda göre). Bu dosyaları **üst panel yazar** (aşağıda "Özel alan adı haritaları"); elle yazılmaz. Alan adı başına sertifika dosyası yok (aşağıda "Özel alan adı ve Cloudflare for SaaS").

## Sunucudaki dosyalar (`QT_CONFIG_DIR/nginx`, salt okunur bağlanır)

```
tls/platform.crt, tls/platform.key        platformun joker sertifikası (aşağıda)
tls/storefront.crt, tls/storefront.key    vitrin alan adınınki (yalnız QT_STOREFRONT_DOMAIN ayarlıysa)
cp-allow.conf                             ör. "allow 203.0.113.10;" (boşsa üst panel kimseye açılmaz)
```

`cp-allow.conf` var olmalıdır (boş olabilir); yoksa nginx açılmaz.

## Özel alan adı haritaları (üst panel yazar)

`domains.map`, `redirects.map`, `primary.map` compose'un `edge-maps` biriminde durur: üst panel `/var/lib/qt-edge-maps`'e yazar (`CP_EDGE_MAPS_DIR`), nginx `/etc/qticaret/edge`'den salt okur. Üst panel bunları kayıtlardan üretir (`apps/control-plane/src/lib/domains/edge-maps.ts`): her dakika (`cp-edge-maps` işi) ve bir alan adı doğrulanınca, birincil yapılınca ya da silinince hemen. Metin değiştiyse dosyayı bütün olarak yazar (geçici dosya + `rename`) ve `com.quantticaret.role=edge` etiketli nginx'e `SIGHUP` gönderir (`docker kill --signal HUP`, `docker-api` üzerinden; `ALLOW_RESTARTS`). Yeniden yükleme bağlantıları düşürmez; nginx'in reddettiği dosyada çalışan yapılandırma kalır.

- `domains.map`: alan adı → Mağaza No. Mağazanın **doğrulanmış** (`verified`/`active`) özel alan adları ve doğrulanmış bir kök alan adının `www` ikizi (`oflazknife.com` için `www.oflazknife.com`), o adı başka bir mağaza **doğrulamamışsa** (bekleyen ya da düşmüş bir kayıt ikizi engellemez). Ters yön yok: `www.<kök>`'ün kanıtı kökü kanıtlamaz. Platformun adları (`PLATFORM_DOMAIN`, `STOREFRONT_DOMAIN` ve nginx'in `QT_DOMAIN`, `QT_STOREFRONT_DOMAIN`'i, `CP_EDGE_PLATFORM_DOMAINS`) ve altındakiler hiç yazılmaz. Kapanmış (`closed`) mağaza yok.
- `redirects.map`: böyle bir ikiz → mağazanın birincil özel alan adı (birincil platform alt alan adıysa eşlendiği ad). `10-default` buraya 301 verir: sahip ikinci kayıt eklemez, bir sayfa tek adreste (docs/13).
- `primary.map`: mağaza kodu → birincil özel alan adı (yedek vitrin adı buraya 301; panelin `frame-src`'si).

Bu dosyalar nginx yapılandırmasıdır (`;`, `}` ya da `$` taşıyan değer yapılandırmaya kod ekler): üst panel her değeri yazmadan önce denetler (alan adı `^[a-z0-9-]+(\.[a-z0-9-]+)+$` ve platform adı değil, Mağaza No `^[1-9][0-9]{5,6}$`, kod `^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,29}$`); tutmayan satır yazılmaz, logda `cp.edge_maps_skipped`. nginx dosyaları `.ma[p]` deseniyle okur: henüz yazılmamışlarsa (yeni sunucu) açılır ve özel alan adı yoktur. Cloudflare for SaaS açıkken bir ikiz Cloudflare'de ayrı custom hostname değildir; ikizin de gelmesi için sahibi onu panelde ayrıca ekler.

Statik derlemeler `QT_WEB_DIR`'de: `panel/` (`pnpm --filter panel build` çıktısı) ve `cp-panel/` (`pnpm --filter control-plane-panel build`; yönlendirme sayfası derlemede `VITE_SHOP_PANEL_URL_TEMPLATE=https://{code}.<domain>` ile kurulur: mağaza kodunu sorar ve `{code}` yerine yazıp oraya gönderir; değişken boşsa sayfa yerel geliştirmedeki gibi üst panele sorar, canlıda o yol 404 döner).

## Sertifika (sahada; burada denenemez)

Platformun joker sertifikası iki ad taşır: `<domain>`, `*.<domain>` (bir joker yalnız bir seviyeyi kapsar; bütün platform adları tek seviyedir, Cloudflare'in ücretsiz Universal SSL'i de yeter). Vitrin alan adı ayarlıysa ikinci sertifika: `<vitrin-alan-adı>`, `*.<vitrin-alan-adı>` (`tls/storefront.*`). Joker için yalnız DNS-01 olur:

```sh
certbot certonly --dns-cloudflare --dns-cloudflare-credentials /etc/qticaret/cloudflare.ini \
  -d platform.example -d '*.platform.example'
certbot certonly --dns-cloudflare --dns-cloudflare-credentials /etc/qticaret/cloudflare.ini \
  -d storefront.example -d '*.storefront.example'
```

Cloudflare API belirteci yalnız o bölgenin DNS düzenleme yetkisiyle açılır. Yenilemeden sonra dosyalar `tls/`'ye kopyalanır ve `nginx -s reload`. Cloudflare önde ve "Full (strict)" ise Cloudflare Origin CA sertifikası da kullanılabilir (yalnız Cloudflare'in tanıdığı bir sertifikadır; Cloudflare kapatılırsa tarayıcılar reddeder).

## Özel alan adı ve Cloudflare for SaaS (adr/0061 Ek 2026-12-11)

Mağazanın kendi alan adı sunucuya doğrudan gelmez: müşteri `www.<alan> CNAME edge.<domain>` ekler, üst panel alan adını TXT kanıtından sonra platform bölgesinde **custom hostname** yapar, ziyaretçinin sertifikasını Cloudflare verir ve isteği fallback origin'e (`edge.<domain>`, bu sunucu) getirir. Cloudflare'in belgesine göre (Cloudflare for SaaS, "Connection request details") fallback origin'e giden bağlantıda **Host da SNI da özel alan adıdır**. Bu yüzden:

- **Eşleme:** `default_server` (`10-default`) Host'u `domains.map`'te arar; satırı olmayan ad 444. Satırları üst panel yazar (yukarıda "Özel alan adı haritaları"): alan adı doğrulanınca eklenir, kaldırılınca silinir.
- **TLS:** `domains.map`'teki ad için el sıkışmada platformun sertifikası (`tls/platform.crt`, `*.<domain>`) sunulur (`00-http` `$qt_custom_cert`); listede olmayan ad yine el sıkışamaz (`tls/none.crt` yoktur, olmamalıdır). Sertifika özel alan adını kapsamadığı için Cloudflare bu adlarda "Full (strict)" doğrulamasından geçemez (526 beklenir): bölgede bir **Configuration Rule** yalnız platform dışı adlar için SSL'i "Full" yapar (Configuration Rules bütün planlarda var); platform adları "Full (strict)" kalır. Başka yollar neden değil: Origin CA sertifikası yalnız Cloudflare'deki kendi bölgelerimizin adlarına çıkar; sunucuda özel alan adı başına sertifika (HTTP-01) her alan adı için ayrı alma ve yenileme işi demek; custom hostname'e `custom_origin_server` verilirse SNI origin'in adı olur ama Cloudflare belgesi Host ile SNI ayrışınca "Full (strict)" kullanılamayacağını söyler; SNI'yi değiştirmek (`custom_origin_sni`, Origin Rules SNI override) yalnız Enterprise'da.
- **HTTP-01 yok:** sertifika doğrulamasını Cloudflare kendi kenarında yanıtlar (`ssl.method: http`); `/.well-known/acme-challenge/` konumu eski elle bağlamadan kalma, kullanılmıyor.

## Cloudflare ve ziyaretçi adresi

`snippets/realip-cloudflare.conf`: `CF-Connecting-IP`'ye yalnız Cloudflare'in adreslerinden gelen bağlantıda güvenilir; ondan sonra `$remote_addr` ziyaretçidir. Yukarı akışa giden `X-Forwarded-For` **yazılır, eklenmez**: yalnız bu adres. Ziyaretçinin gönderdiği `X-Forwarded-For`, `CF-Connecting-IP`, `Forwarded` ve `X-Qt-Client-*` silinir. Bu yüzden:

- backend: `trust proxy = 1` olduğu gibi doğru; **`TRUST_CF_CONNECTING_IP` kapalı kalır** (başlık zaten silinir),
- vitrin: `STOREFRONT_TRUSTED_PROXY_HOPS=0`: başlıkta tek girdi var ve o ziyaretçinin adresi; sağında bizim yazdığımız başka girdi yok (provisioner `webEnv`). `1` bu tek girdili başlıktan hiç adres okumaz: vitrin backend'e "bilinmiyor" imzalar, backend her alışverişçiyi vitrin kapsayıcısının adresiyle sayar ve mağazanın bütün ziyaretçileri tek hız sınırı kovasını paylaşır (2026-12-02 yük denemesi: dakikada 240'lık `card_facts` 28 sn'de doldu, sayfaların yarısı 503),
- vitrin port yayınlamaz; `firewall/docker-user.sh` ile platform ağında ona yalnız nginx ve üst panel ulaşır (mağazadan mağazaya kapalı), iç ağında yalnız kendi backend'i; ana makinedeki süreçler de ulaşır (bu trafik DOCKER-USER'dan geçmez). nginx'i atlayan bu çağıranların yazdığı `X-Forwarded-For`'a vitrin inanır (eski `1` ayarında da iki girdiyle aynıydı); hepsi zaten güvenilen bileşenlerdir, kabul edilen risk. Ek savunma (nginx'ten vitrine sır bir kenar başlığı) ayrı iş,
- liste ayda bir ve canlıya çıkmadan önce `cloudflare-ips.sh` ile yenilenir (bu ortamdan Cloudflare'e erişilemediği için 2026-11-30'da canlı listeyle karşılaştırılamadı).

Kaynağı yalnız Cloudflare'e açmak (güvenlik duvarında 443'ü Cloudflare aralıklarına daraltmak) ancak bütün özel alan adları da Cloudflare'in arkasındaysa olur; Cloudflare for SaaS ile (yukarıda) öyledir.

## Başlıklar, sınırlar

- Panel: HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'` ve panel CSP'si (Turnstile; tema düzenleyicinin önizlemesi için `frame-src`'de mağazanın yedek vitrin adı, iki durumdan hangisi geçerliyse, ve `primary.map`'teki birincil alan adı). Backend yanıtlarında uygulamanın başlıkları gizlenip tek kopya yazılır, Medusa'nın kendi 401'i de alır.
- Depo: `nosniff`, `default-src 'none'; style-src 'unsafe-inline'; sandbox`, HTML/XML/JS `attachment`, imzalı bağlantıda `private, no-store`; liste ve yazma yalnız platform ağından. SVG `<img>` içinde görünür, doğrudan açılınca kum havuzunda.
- Gövde: varsayılan 2 MB; `/admin/uploads` 26 MB, ürün videosu 53 MB, WordPress paketi 51 MB, müşteri içe aktarma 26 MB, katalog / Search Console / fatura PDF'i 11 MB (uygulamanın sınırları + pay; akışla iletilir, uygulama keser). Sıkıştırılmış istek gövdesi 415.
- Hız: adres başına saniyede 10 istek (anlık 100–200), giriş kapısında 2; `/hooks` (ödeme, kargo, fatura sağlayıcıları bütün mağazalara aynı adresten gelir) adres + ad başına 50.
- Log: sorgu dizgisi yazılmaz (imzalı bağlantılar, belirteçler), önizleme ve ödeme bağlantısı belirteçleri (`/onizleme/`, `/ode/`, `/en/preview/`, `/en/pay/`) maskelenir. Hata logu yalnız `crit` (daha alt düzeyler istek satırını sorgusuyla yazar); yukarı akış hataları erişim logunun `upstream_status` alanında.
- Kodlanmış eğik çizgi ya da nokta (`%2F`, `%5C`, `%2E`) taşıyan yol panelde ve üst panelde 400: nginx'in yol eşleşmesiyle uygulamanın gördüğü yol ayrışmasın (üst panelin SES kancasının `allow all`'ı başka yola taşınamaz; kancaya giden yol sabit yazılır).
- Bellek: yanıtlar diske ya da belleğe biriktirilmez (`proxy_max_temp_file_size 0`, depoda `proxy_buffering off`); büyük gövdeler akışla geçer, kalanlar diskteki `nginx-temp` biriminde.
- Depo: yazma/liste kararı bağlantının gerçek adresine bakar (`$realip_remote_addr`; köprü ağ geçidi ve `CF-Connecting-IP` sayılmaz); dışarıdan `response-*` parametreli istek 403.
- Özel bucket'lar: `snippets/files-private.conf` her mağazanın `qt-s<no>-private` bucket'ını listeler; dışarıdan yalnız imzalı bağlantıyla açılır (SeaweedFS de imzasız okumayı reddeder; ikinci duvar). Herkese açık `qt-s<no>-public` imzasız açılır (testte denendi).
- IAM API'si (`POST /`, S3 ile aynı port): yalnız üst panelin adresinden (`snippets/files-admins.conf`). **Bu bir güvenlik denetimidir, kolaylık değil:** SeaweedFS 4.48'de her kimlik kendine anahtar yazabilir (`CreateAccessKey` kendi üzerine, izin gerekmez, hiçbir ilke reddedemez; 2026-12-01 canlı denemesi). Bu kural gevşetilmez; depo mağazalara bu kural olmadan açılmaz.
- Kalan risk: `infra/docker/README.md` "Kalan risk: nesne deposu".

## Vitrin

Provisioner her mağazanın vitrinini `qt-s<no>-web` kapsayıcısı olarak açar (docs/08 "DockerProvisioner", rol `web`): platform ağında `s<no>-web.<bölge>` (özel alan adının yukarı akışı) ve `<kod>.v.<bölge>` (yedek vitrin adınınki) takma adları, port 8000. Platform ağında mağazadan mağazaya trafik kapalı olduğu için (vitrin ve backend ikisi de mağaza aralığında) vitrin kendi iç ağına (`qt-s<no>-web`: yalnız vitrin ve backend'in HTTP süreci; mağazanın olay Redis'inin ağı değil) da girer ve backend'e oradan bağlanır (`MEDUSA_BACKEND_URL=http://qt-s<no>-shared:9000`, ayrık düzende `-server`). `STOREFRONT_TRUSTED_PROXY_HOPS=0` (yukarıda "Cloudflare ve ziyaretçi adresi"). Ödeme origin'leri varsayılanda (PayTR, iyzico).

## Deneme

`test/test-nginx.sh`: nginx'i kendinden imzalı sertifikalar ve sahte yukarı akışlarla iki geçici kapsayıcıda açar (vitrin alan adı boş ve ayarlı), her adı ve yolu curl ile dener, sonra her şeyi siler. Yalnız Docker gerekir.

# Q-Ticaret satış sitesi (kendi mağazamız)

Satış sitemiz, kendi altyapımızda çalışan bir mağazanın **kendi düzenidir**; hazır görünüm (preset) değildir, `packages/sector-packs`'e hiçbir şey eklenmez. Marka adı `store_name` ayarından gelir (şimdilik "Q-Ticaret", geçici); metinlerde ad gerekiyorsa `{mağaza_adı}` belirteci kullanılır, tema kodunda ad yazılmaz.

## Dosyalar (`profil/`)

- `profil.json`: mağaza adı, ana sayfa SEO başlığı/açıklaması, 8 içerik sayfası (Teklif al dahil) (metinleri düzende, Markdown dosyası yok), ana menü ve iki alt bilgi sütunu.
- `duzen.json` (`quant-shop-layout`): görünüm ayarları (`theme`), ana sayfa (13 bölüm) ve sayfaların bölümleri (Özellikler, Fiyatlar, Taşıma, Entegrasyonlar, Referanslar, İletişim, Teklif al, Hakkımızda). Bağlantılar `{ "$href": "/fiyatlar", "label": "…" }` biçiminde yazılır, yüklenirken kayda bağlanır.
- `duzen.en.json`: düzenin İngilizce metinleri (bölüm kimliği → alan yolu).

Düzen, yüklenince **taslağa** yazılır; yayın panelden (Tema düzenleyici → Yayınla) yapılır. Fiyat, karşılaştırma tablosu gibi bölümler için `storefront.marketing_sections` bayrağı yükleyici tarafından açılır.

## Yükleme

```sh
# Satış sitesi mağazasına (ad, SEO, sayfalar, menüler, düzen):
pnpm --filter @qticaret/backend shop:profile ../../docs/gecis/qticaret-site/profil

# Yalnız düzen, başka bir yerel mağazada önizleme için (ayarlar, menüler ve var olan sayfalar değişmez; düzenin
# görünümü ve görselleri taslağa/ortam kitaplığına girer; eksik sayfalar yalnız başlıkla açılır):
pnpm --filter @qticaret/backend shop:profile ../../docs/gecis/qticaret-site/profil only-layout
```

Tekrar çalıştırılabilir: ana sayfa ve adı geçen sayfaların taslaktaki bölümleri yenilenir; taslaktaki temaya düzenin `theme` alanları yazılır; diğer gruplar (üst/alt bilgi, ürün ve kategori sayfası) olduğu gibi kalır.

## Kurallar

- Olmayan özellik "var" yazılmaz: pazaryeri entegrasyonu, mobil uygulama ve çoklu para birimi fiyat kartlarında ve tabloda **Yakında** (`soon`).
- Uydurma müşteri yorumu ya da logo yok: `quotes` ve `logo_grid` gerçekleri gelene dek düzende yok; Referanslar sayfası taslak.
- Fiyatlar araştırmanın önerisidir (KDV hariç, sahte üstü çizili fiyat yok); son rakamlar sahibin kararı.
- Düzeni bozan bir değişiklik `apps/backend/src/scripts/shop-profile/__tests__/qticaret-site.unit.spec.ts` testinde yakalanır (şema, İngilizce metinlerin tamamı, bağlantılar).

## Görseller (`profil/gorseller/`)

Ürünün gerçek ekranları, çizim yok. Düzende `{ "$image": "gorseller/x.webp", "alt": "…" }` yazılır; yükleyici dosyayı panelin yüklemesi gibi ortam kitaplığına koyar (bayt denetimi, temizleme, kitaplıkta kalır) ve adı + baytı aynı dosyayı ikinci çalıştırmada yeniden kullanır. Her dosya WebP, en çok 400 KB (test denetler).

| Dosya | Ekran | Bölüm |
|---|---|---|
| `vitrin.webp` | örnek bıçak mağazasının ana sayfası (1440 geniş) | `qtacilis` |
| `tema-duzenleyici.webp` | tema düzenleyici, kategori sayfası önizlemesi (4:3 kırpım) | `qttema` |
| `seo-danismani.webp` | ürün düzenleme, SEO danışmanı kartı | `qtseoyonu` |
| `eposta-tuvali.webp` | toplu mesaj, İçerik sekmesi, "İndirim kuponu" hazır düzeni | `qtpazarlama` |
| `kargo.webp` | Ayarlar → Kargo ve teslimat, kargo hizmetleri | `qtkargoodeme` |

Yerel panelden Playwright ile 2× çekildi; oturum açan hesap, Next.js geliştirici rozeti ve çerez bandı gizlendi, test mağaza adı ekranda "Atölye Bıçak" olarak gösterildi. Yeniden çekerken aynı ayıklamayı yap.

## Görünüm (`theme`)

Düzenin `theme` alanı taslaktaki temanın üstüne alan alan yazılır (yalnız düzen yüklemesinde de):

- **Renk:** mürekkep indigo `#1f2a6b` (düğmeler, taşıma bandı), mercan vurgu `#ff6b3d` (küçük vurgular), serin açık zemin (`cool`). Bıçak mağazasının kırmızısından ve "krem + serif + kiremit" kalıbından ayrı; Stripe/Linear çizgisinde koyu mürekkep + tek sıcak vurgu.
- **Yazı:** başlık Plus Jakarta Sans, gövde Inter; vurgulu başlık kelimesi yok (`title_accent: none`).
- **Hareket:** `lively`, bölüm aralığı `normal` (kaydırınca belirme, düğme basma, görsel yumuşak giriş; "hareketi azalt" tercihine uyar). Kendi kendine oynayan tek şey entegrasyon şeridi (yavaş, üzerine gelince durur).
- **Ritim:** görselli metinler sol/sağ dönüşümlü, ikisi `well` zeminde; "Mağazan yalnız senin" koyu (`stage`) dar bant; taşıma adımları marka renginde (`primary`); fiyat kartlarında cam (`glass: on`); kapanış koyu zemin.

## İletişim formları

- `/iletisim`: `contact` bölümü `purpose: "demo"` (demo isteği). Açılış ve fiyat kartlarındaki "Sizi arayalım" buraya gelir.
- `/teklif` (Teklif al): `purpose: "quote"`, hizmet listesi: Mağaza, Büyüme, Kurumsal paket ve taşıma. Kurumsal kartın "Teklif alın" düğmesi buraya gelir.

Formların çalışması için mağazanın iletişim bilgileri (e-posta, telefon, WhatsApp) panelden girilir; `help` bölümleri bu bilgileri gösterir. Ana sayfada yazılar bölümü yok; blog yazıları gelince eklenebilir.

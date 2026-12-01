# Q-Ticaret satış sitesi (kendi mağazamız)

Satış sitemiz, kendi altyapımızda çalışan bir mağazanın **kendi düzenidir**; hazır görünüm (preset) değildir, `packages/sector-packs`'e hiçbir şey eklenmez. Marka adı `store_name` ayarından gelir (şimdilik "Q-Ticaret", geçici); metinlerde ad gerekiyorsa `{mağaza_adı}` belirteci kullanılır, tema kodunda ad yazılmaz.

## Dosyalar (`profil/`)

- `profil.json`: mağaza adı, ana sayfa SEO başlığı/açıklaması, 7 içerik sayfası (metinleri düzende, Markdown dosyası yok), ana menü ve iki alt bilgi sütunu.
- `duzen.json` (`quant-shop-layout`): ana sayfa (13 bölüm) ve sayfaların bölümleri (Özellikler, Fiyatlar, Taşıma, Entegrasyonlar, Referanslar, İletişim, Hakkımızda). Bağlantılar `{ "$href": "/fiyatlar", "label": "…" }` biçiminde yazılır, yüklenirken kayda bağlanır.
- `duzen.en.json`: düzenin İngilizce metinleri (bölüm kimliği → alan yolu).

Düzen, yüklenince **taslağa** yazılır; yayın panelden (Tema düzenleyici → Yayınla) yapılır. Fiyat, karşılaştırma tablosu gibi bölümler için `storefront.marketing_sections` bayrağı yükleyici tarafından açılır.

## Yükleme

```sh
# Satış sitesi mağazasına (ad, SEO, sayfalar, menüler, düzen):
pnpm --filter @qticaret/backend shop:profile ../../docs/gecis/qticaret-site/profil

# Yalnız düzen, başka bir yerel mağazada önizleme için (ayarlar, menüler ve var olan sayfalar değişmez;
# eksik sayfalar yalnız başlıkla açılır):
pnpm --filter @qticaret/backend shop:profile ../../docs/gecis/qticaret-site/profil only-layout
```

Tekrar çalıştırılabilir: ana sayfa ve adı geçen sayfaların taslaktaki bölümleri yenilenir; taslaktaki diğer gruplar (üst/alt bilgi, ürün ve kategori sayfası, tema) olduğu gibi kalır.

## Kurallar

- Olmayan özellik "var" yazılmaz: pazaryeri entegrasyonu, mobil uygulama ve çoklu para birimi fiyat kartlarında ve tabloda **Yakında** (`soon`).
- Uydurma müşteri yorumu ya da logo yok: `quotes` ve `logo_grid` gerçekleri gelene dek düzende yok; Referanslar sayfası taslak.
- Fiyatlar araştırmanın önerisidir (KDV hariç, sahte üstü çizili fiyat yok); son rakamlar sahibin kararı.
- Düzeni bozan bir değişiklik `apps/backend/src/scripts/shop-profile/__tests__/qticaret-site.unit.spec.ts` testinde yakalanır (şema, İngilizce metinlerin tamamı, bağlantılar).

## Eklenecek ekran görüntüleri

Görsel alanları şimdilik boş; metin bölümleri `rich_text` "pane". Görüntü gelince ilgili bölüm `with_image` biçimine geçer (görsel ortam kitaplığına yüklenir, AVIF/WebP):

| Bölüm (`id`) | Görüntü |
|---|---|
| `qtacilis` (hero) | panel + vitrin yan yana (ana görsel) |
| `qttema` | panel tema düzenleyici (bölüm listesi + önizleme) |
| `qtyapayzeka`, `ozyapayzeka` | ürün açıklaması yapay zekâ taslağı, onay düğmesiyle |
| `ozseoayar`, `qtfarklar` | SEO danışmanı: puan ve öneri listesi |
| `qtkargoodeme`, `ozkargo` | sipariş ekranı (kargo etiketi, fatura durumu) |
| `qtpazarlama`, `ozpazarlama` | e-posta tuvali (kampanya e-postası düzenleyici) |
| `ozmagaza` | vitrin görünümleri (2–3 hazır görünüm) |

Ayrıca: `contact` bölümünün çalışması için mağazanın iletişim bilgileri (e-posta, telefon, WhatsApp) panelden girilir; `help` bölümleri bu bilgileri gösterir. Blog yazısı eklenene dek ana sayfadaki yazılar bölümünü (`qtyazilar`) panelden gizle ya da ilk yazıları ekle.

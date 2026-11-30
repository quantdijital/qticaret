# ADR-0089: Mağaza içeriğinin çevirisi: dil başına kardeş satır

- **Durum:** Önerildi (Oğuzhan, 2026-11-29; sahip kararıyla C2 burada yazıldı)
- **Tarih:** 2026-11-29
- **İlgili:** docs/24 (§1, §2.1, §3 C, §5 satır 3–5, §7 K10, K11, K14, K22, K24), adr/0015 (SEO alanları), adr/0017 ve `modules/url-registry` (adresler), adr/0019 (zengin metin), docs/22–23 (yapay zekâ ve kredi).

## Bağlam

Vitrin birden çok dil konuşacak, ilki İngilizce (docs/24 §1); dil eklemek tek listeye kod eklemektir (`LOCALE_ROOTS` → `STOREFRONT_LOCALES`, `lib/seo/locales.ts`). Medusa'nın çekirdek varlıkları (ürün, varyant, kategori, koleksiyon, tür, etiket) Medusa Translation modülüyle çevrilir (C1, 2.22.7). **Bizim modüllerimizin** (SEO alanları, içerik ve blog, marka, katalog uzantıları, menüler, nitelikler, açılır pencereler, tur programı, tema bölüm metinleri; docs/24 §3 C tablosu) her dil için kendi deposu gerekir.

Kısıtlar:
- **Türkçe hiç değişmez** (docs/24 kesin şart): bugünkü satırlar, okuyucular ve Türkçe Store API cevabı aynı kalır; İngilizce yazmak Türkçe satıra dokunmaz.
- **Geri düşüş yok** (K10, K22): çevirisi eksik sayfa o dilde yoktur (404, hreflang ve site haritasında yok); Türkçe metin İngilizce sayfaya girmez.
- **Yapay zekâ taslağı onaysız yayımlanmaz** (K14).
- **Slug ve SEO alanları dil başına** (K11); yinelenen başlık denetimi dilleri karıştırmaz.
- Gövdelerimizin çoğu `json` (zengin metin belgesi, tema `draft/published`, tur `program`).

### Medusa Translation bizim varlıklarımızı taşıyabilir mi? (kurulu 2.22.6 kaynağı)

- `@medusajs/utils` `DmlEntity.getTranslatableEntities()` `model.text().translatable()` alanı olan **her** DML varlığını kaydeder; modülün `onApplicationStart_`'ı bunlardan `translation_settings` satırı kurar. Yani bizim modülün varlığı da kayda girer: **evet, teknik olarak bağlanabilir.**
- Ama: `translatable()` yalnız `text` özelliğinde var (`dml/properties/text.d.ts`); `json` alanlar çevrilemez.
- Depo `translation(reference_id, reference, locale_code, translations json, translated_field_count)`, benzersiz `(reference_id, locale_code)`. Durum (taslak/onay) alanı yok; değerler tek JSON'da, dil başına indeks (başlık hash'i) kurulamaz; varlığa yabancı anahtar ve silme zinciri yok.
- `locale_code` BCP 47 (`en-US`, tohumlar `loaders/defaults.js`); bizim dil kodumuz yalnız dil (`en`, K16).
- Okuma tarafında Medusa çeviriyi özgün kaydın üstüne bindirir; çeviri yoksa **özgün metin döner** (docs/24 §2.1). Bu, K10/K22'nin tersi.

## Karar

### 1. Depo: aynı tabloda dil başına kardeş satır

Bizim modelin tablosuna üç sütun eklenir; ayrı çeviri tablosu açılmaz:

| Sütun | Anlam |
|---|---|
| `locale` (`text`, varsayılan `'tr'`) | satırın dili. `enum` değil: dil eklemek göç istemez |
| `source_id` (boş olabilir, aynı tabloya yabancı anahtar, `on delete cascade`) | çeviri satırının Türkçe (kaynak) satırı; kaynak satırda boş |
| `translation_status` (`draft` / `pending_review` / `approved`, varsayılan `approved`) | çeviri satırının onay durumu; kaynak satır hep `approved` |

- **Türkçe satır kaynaktır**, bugünkü yerinde durur, bugünkü bağlantı (module link) ve okuyucular ona bakar. Çeviri satırları bağlanmaz, kaynağa `source_id` ile asılır; `(source_id, locale)` benzersiz.
- Çeviri satırında **yalnız çevrilen alanlar** dolar. Dilden bağımsız alanlar (kimlikler, sıralar, bayraklar, görsel dosyası, robots ve canonical tercihi) yalnız kaynakta tutulur; çeviri satırındaki karşılıkları boş kalır ve okunmaz.
- Hash, arama gibi türetilmiş alanlar dil başına hesaplanır; indeksler `locale`'i içerir (yinelenen başlık dil içinde).
- Tema belgesi gibi yapı ile metnin aynı `json`'da durduğu modelde de ilke aynıdır: **yapı kaynakta, metin dil satırında** (C5, belge içindeki bölüm/blok kimliğine göre metin haritası).

Neden ayrı `<model>_translation` tablosu değil: aynı sütun tipleri, doğrulayıcılar (zod şemaları, uzunluk sınırları, temiz metin, hash) ve okuyucu şekli tekrar kullanılır; bir dilin cevabı Türkçeyle aynı şekildedir. Bedeli: çeviri satırında boş kalan yapısal sütunlar. Kabul edilebilir.

### 2. Medusa Translation yalnız çekirdek varlıklarda

Çekirdek varlıklar C1'deki gibi Medusa Translation'da kalır (ürün başlığı, kategori adı…). Bizim varlıklarımız ona bağlanmaz: `json` gövdeler, onay durumu, dil başına indeks ve silme zinciri olmadan K10/K14/K22 karşılanamaz. Tamamlanma hesabı ikisini de aynı biçimde okur: çekirdek çeviri bir `alan → değer` haritası olarak ortak yardımcıya verilir.

### 3. Zorunlu alanlar ve tamamlanma

Her model için ortak yardımcıda (`apps/backend/src/lib/translations/models.ts`, `TRANSLATION_MODELS`) iki liste: **çevrilen alanlar** ve bunların içinden **zorunlu alanlar**.

- Zorunlu alan **yalnız kaynakta doluysa** sayılır (Türkçesi boş açıklamanın İngilizcesi istenmez).
- Bir sayfa o dilde **tam** = sayfayı kuran her kaydın (varlık, uzantısı, SEO satırı) zorunlu alanları dolu **ve** çeviri satırı `approved` **ve** url-registry'de o dilde adresi var (C3).
- İsteğe bağlı alan çevrilmemişse o dilde **gösterilmez**; Türkçesi konmaz.
- Hesap: `{ required, translated, missing[] }` (+ `complete`); okumada hesaplanır, saklanmaz (C6 listesi gerekirse önbellekler).
- "Dolu": boşluktan arınmış metin; zengin metin belgesinde en az bir boş olmayan metin düğümü; dizide en az bir dolu öğe.

| Model | Çevrilen alanlar | Zorunlu (kaynakta doluysa) | PR |
|---|---|---|---|
| `seo_meta` | `seo_title`, `seo_description`, `focus_keyword`, `og_image_alt` | yok: hepsi şablonun üstüne yazan seçimlik alanlar; boşsa o dilin şablonu ve o dilin varlık metni kullanılır | C2 (bu ADR) |
| ürün uzantısı | `description_doc`, `summary_doc`, `badge`, ek ürün etiketleri | `description_doc`, `summary_doc` | C4 |
| kategori / koleksiyon uzantısı, kategori görseli | `description`, `description_doc`, `image_alt`, `alt` | `description_doc` | C4 |
| marka | `name`, `description`, `description_doc` | `name`, `description_doc` | C4 |
| içerik kaydı, landing | başlık, `body`, özet, `excerpt`, `image_alt` | başlık, `body` | C4 |
| içerik terimi, yazar | ad, `facet_value`, `job_title`, `bio` | ad | C4 |
| menü ve menü bağlantısı | `label`, `title`, `url` (yalnız `url` türünde) | `label`; `url` türünde `url` | C5 |
| nitelik tanımı ve değerleri | `label`, `unit`, `group`, `options`, `aliases`, `option_title` | `label`, seçenek adları | C4 |
| açılır pencere | `title`, `body`, `image_alt`, `button_label`, `button_href` | `title`, `body`, `button_label` | C4 |
| tur (`bookable`) | `program` metinleri, yolcu alanı ve iptal basamağı etiketleri | `program` gün başlıkları ve metinleri | C4 |
| tema bölüm metinleri | bölüm/blok metinleri | görünen her metin | C5 |

Alan adlarını ilgili PR kesinleştirir ve `TRANSLATION_MODELS`'e yazar; bu tablo kuraldır, liste koddadır.

### 4. Yapay zekâ taslağı ve onay (K14)

- Durumlar: `draft` (yarım, elle), `pending_review` (onay bekliyor), `approved` (yayında sayılır).
- **Yapay zekânın yazdığı satır her zaman `pending_review`** (ya da `draft`) olur; yapay zekâ `approved` yazamaz. Onaylı satırın üstüne yapay zekâ yazarsa satır `pending_review`'a düşer.
- **Yalnız insan onaylar.** İnsanın elle kaydettiği çeviri varsayılan olarak `approved`'dır (yazan okumuştur); isterse `draft` bırakır.
- Yalnız `approved` satır tamamlanmaya ve Store API'ye girer. Toplu onay tek tek ya da örneklem incelemesiyle (C7); başlık, meta ve JSON-LD metni de incelenir. Onay denetim kaydına yazılır.
- Geçiş kuralı ortak yardımcıdadır (`lib/translations/status.ts`); yazan her iş akışı onu çağırır.

### 5. Slug

Slug url-registry'de dil başına girişle tutulur (`(locale, path)` benzersiz, şema hazır). İngilizce girişi olmayan kaydın İngilizce adresi yoktur; Türkçe slug'a düşülmez. Slug değişince 301 dil içinde kalır (C3, K11).

### 6. API'de dil

- **Store API:** dil yalnız `?locale=` sorgusuyla (`storefrontLocaleOf`); `x-medusa-locale` başlığı yok sayılır (K24). Yoksa varsayılan dil: bugünkü Türkçe cevap aynen. Çeviri dilinde yalnız tam ve onaylı kayıt döner; eksikse kayıt **yoktur** (tekil uçta 404, listede yok), Türkçeye düşülmez. Önbellek anahtarı dili içerir.
- **Yönetici API'si:** bizim kayıtlarımızın okuma ve yazma uçları `?locale=` alır; yoksa Türkçe (bugünkü davranış). Çeviri dilinde yalnız çevrilen alanlar yazılabilir, ötekiler `translation.field_not_translatable` ile reddedilir. Kaynak satır yoksa boş bir kaynak satır açılır (boş satır "satır yok"la aynı sonucu verir: alanlar şablona düşer).
- Dil kodu `STOREFRONT_LOCALES`'e karşı doğrulanır; çeviri hedefi varsayılan dil olamaz (`translationLocaleOf`).

### 7. Silme

- Kayıt silinince bağlantının `deleteCascade`'i kaynak satırı siler; modelin `cascades({ delete: ["translations"] })`'ı ve yabancı anahtarın `on delete cascade`'i çeviri satırlarını da götürür.
- Bir çeviri satırı tek başına silinebilir (o dil eksik olur, sayfa o dilde kaybolur).
- Bir dil listeden çıkarılırsa satırları silinmez, yalnız sunulmaz; dil geri eklenince döner.

### 8. Yeni dil eklemek

1. `packages/ui/src/routes.ts` `PREFIXED_LOCALES` (backend `LOCALE_ROOTS`) listesine kod; `STOREFRONT_LOCALES` ondan türer.
2. Göç yok (`locale` metin); yardımcı yeni dili kendiliğinden hedef kabul eder.
3. Çekirdek varlıklar için Medusa'nın locale kaydına eşleme (C1'deki kod biçimi).
4. Panelde dil sekmesi ve eksikler listesi listeden türer (C6).

## Alternatifler

| Seçenek | Artı | Eksi |
|---|---|---|
| **Aynı tabloda kardeş satır (seçilen)** | Türkçe satır ve okuyucular değişmez; aynı doğrulayıcılar ve şekil; dil başına indeks; silme zinciri; dil eklemek göçsüz | çeviri satırında boş yapısal sütunlar; okuyucu dili seçerken ikinci sorgu ya da ilişki (`translations`) |
| Ayrı `<model>_translation` tablosu | tablolar temiz, yapısal sütun yok | her model için ikinci tablo ve şema; doğrulayıcı ve okuyucu ikilenir; aynı ilke için daha çok kod |
| Kayıtta dil başına JSON sütunu (`translations: { en: {...} }`) | göç tek sütun, okuma tek satır | Türkçe satır her İngilizce yazımda değişir (kesin şartla çelişir); dil başına indeks ve benzersizlik yok; eşzamanlı yazım çakışır; durum her alan için JSON içinde |
| Medusa Translation (bizim varlıklarda da) | çekirdekle tek depo, sorgu dili kendiliğinden bindirir | yalnız `text` alan; onay durumu yok; özgün metne geri düşer (K10/K22'ye aykırı); BCP 47 kodu; dil başına indeks ve silme zinciri yok |

## Sonuçlar

- `seo_meta` bu ADR'yle dile geçer: `locale`, `source_id`, `translation_status`; hash indeksleri `locale`'li; `(source_id, locale)` benzersiz. Türkçe satır ve bağlantı aynı; `GET/PUT /admin/seo/:type/:id?locale=en` İngilizce satırı okur/yazar.
- Ortak yardımcı `apps/backend/src/lib/translations/`: dil doğrulama, model alanları, tamamlanma, durum geçişleri.
- **Tüketenler:** C3 adres girişleri (tamamlanmada adres şartı); C4 her modelin dil satırı ve Store API `?locale=`; C5 tema metinleri, menüler ve vitrin "çeviri tamam mı" denetimi; C6 panel sekmesi, tamamlanma göstergesi ve eksikler listesi (`completeness`); C7 yapay zekâ çevirisi (`statusAfterWrite`, `assertTransition`); C8 indekse açma ve advisor'ın dil başına kuralları (yinelenen başlık dil içinde).
- Açık: İngilizce SEO yazımının denetim kaydı (bugünkü kayıt yalnız Türkçe satırın önce/sonrasını alır; C6'da dil eklenir). Ürün çoğaltma çeviri satırlarını kopyalamaz (C4 kararı, aşağıdaki ek).

## Ek 2026-11-29: C4 bölüm 1 (içerik, marka, katalog uzantıları)

- **Modeller:** `content_entry`, `landing_page`, `content_term`, `content_author`, `brand`, `product_extension`, `collection_extension`, `category_extension`, `category_image` dil sütunlarını aldı (göçler `Migration20261129040000/040100/040200`). Tekil anahtarlar (handle, kategori başına satır) yalnız kaynak satırlarda benzersiz (`source_id IS NULL`). Alanlar `TRANSLATION_MODELS`'te; içerik sayfasının (`kind = page`) gövdesi temanındır (C5), sayfa yalnız başlıkla tamamlanır (`contentEntrySpec`). Yazar adı çevrilmez.
- **Okuyucular:** modül servisleri `list…`/`listAndCount…` çağrılarını kendiliğinden kaynak satırlara daraltır (`listSourceRowsOnly`; `source_id` ya da `locale` adlandıran sorgu hariç). `query.graph` da bu yöntemlerden geçer; böylece bugünkü her okuyucu yalnız Türkçe satırı görür. Ham SQL sayımları `source_id IS NULL` ekledi.
- **Yazma:** bugünkü yönetici uçları `?locale=en` alır (`/admin/content/:id`, `/admin/landings/:id`, `/admin/brands/:id`, `/admin/products/:id/catalog`); gövde çevrilen alanlar + `translation_status`, öteki alan `translation.field_not_translatable`. İş akışı `translations-save-translation`, `actor` zorunlu (panel: `human`). Dil satırının türetilmiş alanları (gövde özeti, kelime sayısı) o dilin metninden hesaplanır. Ürünün Türkçe uzantı satırı yoksa önce Türkçe kaydedilir (`translation.source_missing`).
- **Store API:** `?locale=en` ile `/store/content`, `/store/content/:id`, `/store/landings/:id`, `/store/brands`, `/store/brands/:id` yalnız onaylı ve tam satırı sunar; değilse tekil uçta 404, listede yok. Ürün açıklaması ucu (`/store/products/:id/description`) ürünü 404'e düşürmez: metin yok ve `translation: { locale, complete: false }` döner. Dil satırı olmayan bağlı metinler (yazı kategorisi/etiketi, yazarın unvanı ve biyografisi, filtre sayfasının seçenek adı) çeviri dilinde boş gelir, Türkçesi konmaz. Türkçe cevaplar değişmedi.
- **Ürün çoğaltma:** dil satırları **kopyalanmaz**. Çoğaltma kaynak uzantıyı okur (dil satırları kendiliğinden dışarıda); yeni ürünün metni ve adresi değişeceği için eski çeviri onaysız taşınmaz, panelde eksik olarak görünür.
- **Sonraya (C4 bölüm 2 ve sonrası):** terim, yazar, koleksiyon/kategori uzantısı ve kategori görselinin yazma/okuma yolları (şema hazır); ek ürün etiketleri (`addons` içinde, metin haritası gerekir); ürün listelerindeki rozet ve marka adı (çekirdek ürün okumaları); liste sayfalamasında "onaylı ama eksik" kayıtların sayıma girmesi (sayfa bir kayıt az dönebilir).

## Ek 2026-11-29: C4 bölüm 2 (terim, yazar, katalog metinleri, ek seçenek, açılır pencere, tur programı)

- **Yazma ve okuma yolları tamamlandı:** `content_term`, `content_author`, `collection_extension`, `category_extension`, `category_image` bugünkü yönetici uçlarında `?locale=en` alır (`/admin/content/terms/:id`, `/admin/content/authors/:id`, `/admin/collections/:id/details`, `/admin/category-descriptions/:category_id`, `/admin/category-images/:category_id`; son ikisi ve koleksiyon kategori/koleksiyon kimliğiyle çağrılır, kaynak satır yoksa `translation.source_missing`). Store: terim dil satırı yoksa yazının kategorisi/etiketi ve terim listesinde **yok**; yazarın adı çevrilmez, unvan ve biyografi dilinki ya da boş; koleksiyon metni, kategori belgesi ve kategori görseli alt metni dilinki ya da boş (Türkçesi konmaz; görselin kendisi, görünürlük kaynağındır).
- **Ek seçenek etiketleri:** `product_extension.addon_texts` (yalnız dil satırında; göç `Migration20261129050000`): ek seçenek ve seçim kimliğine göre etiket, açıklama, seçim etiketi. Fiyat, tür, kural kaynaktan; haritaya fiyat yazılamaz (şema katı). Kimlikler ürünün o anki etkin ek seçeneklerine (kendi + şablonları) karşı denetlenir (`translation.addon_unknown`). `/store/products/:id/addons?locale=en` metni dilinkinden ya da `null` verir, `translation.complete` ile; sepet fiyatı hep kaynaktan hesaplanır. Ürün tamlığını engellemez (zorunlu alan değil).
- **Yeni modeller:** `popup` (başlık, gövde, görsel alt metni, düğme yazısı ve bağlantısı; göç `Migration20261129050100`) ve `bookable` (yalnız `program`: adım başına etiket, başlık, metin, görsel alt metni, kaynağın sırasıyla; göç `Migration20261129050200`, `product_id` tekilliği kaynak satırlara daraldı). Yolcu alanları ve iptal kademelerinde metin yok (düzey, gün, oran; vitrin kendi sözcükleriyle yazar). Program dil satırının adım sayısı kaynağınkinden farklıysa sunulmaz (`null`); görsel alt metninde ortam kütüphanesinin Türkçe alt metni yedek olmaz. Açılır pencere yalnız onaylı ve tam satırla İngilizce listede.
- **Ürün listeleri:** `/store/products` (liste ve tekil) `?locale=en` iken yanıttaki `brand` yalnız onaylı ve tam marka satırıyla (adı İngilizce), yoksa `null`; `product_extension` metinleri sunulan satırdan ya da `null`. `/store/card-facts?locale=en` ürünün kendi rozetini onaylı dil satırından alır; yoksa kart "Çok satan"/"Yeni"ye düşer. Okuma hatasında bizim alanlarımız çıkarılır, Türkçe gönderilmez.
- **Sonraya:** nitelik modelleri (`attribute_definition`, `attribute_value`, `attribute_template`, `addon_template`): `hasMany` ilişkileri (`template.definitions`, `definition.values`) `query.graph` içinden kardeş satırları da getirir, `listSourceRowsOnly` iç içe ilişkileri süzmez; Türkçe yanıtları bozmadan nasıl tutulacağı (ilişkisiz ayrı çeviri tablosu ya da ilişki süzgeci) karar ister. Sepet satırına yazılan ek seçenek etiketi, arama dizinindeki marka adı ve SEO JSON-LD (program, marka) dile göre değil.

## Ek C5 (2026-11-29): tema belgesinin metinleri

Tema tasarımı (`storefront_layout`) tek satırlık bir `json` belgedir; yapı (bölümler, sıra, biçim, ayarlar, görseller, bağlantı hedefleri) ile metin aynı belgededir. §1'deki "aynı tabloda kardeş satır" buraya olduğu gibi oturmaz: tasarımı okuyan 30'u aşkın yer `listStorefrontLayouts({}, { take: 1 })` ile tek satır bekler ve çeviri satırının `draft`/`published` sütunu belgeyle aynı şekli taşımaz. Bu yüzden ilke korunur, biçim değişir:

1. **Depo:** dil başına bir satır, ayrı tabloda: `storefront_layout_text(locale, draft, published, published_at, translation_status, updated_by)`, `locale` benzersiz. Türkçe tasarım satırına dokunulmaz, okuyucuları değişmez.
2. **Metin haritası:** `{ "<bölüm kimliği>": { "<bölüm içi yol>": değer }, "$settings": { … } }`. Yol bölüm içindedir (`slides.0.heading`, `items.2.label`); bölüm taşınınca metin onunla gider. Liste öğesinin kimliği yoksa yol sıraya bağlıdır: Türkçede öğe sırası değişirse çeviri o öğelerde yeniden yazılır (bilinen sınır; editörde öğeler yer değiştirince C6'da "güncel değil" işareti).
3. **Hangi alan metin:** bölüm şemaları söyler. `layout-fields.ts` `text()`/`shopText()`, zengin metin belgeleri (`contentDoc`, `footerDoc`, `faqAnswer`), bağlantı etiketi ve `url` türündeki adres, tema ayarlarındaki görünen sözcükler (`count_word`, `all_title`, arama kutusu ipucu) zod kaydına (`lib/translations/slots.ts` `translatable`) işlenir; `textSlotsOf(şema, değer)` belgeyi şemasıyla gezip metinleri yoluyla listeler. Yeni bölüm türü `text()` kullandıkça kendiliğinden çevrilir; ikinci liste yok. Renk örneği adı (`plainText`) ürün seçenek değeriyle eşleştiği için dilsizdir; görünümün menü takımı (`settings.menus`) menülerin kendi çevirisine kalır.
4. **Zorunlu:** şemada `optional`/`nullable`/`default` sarmalı olmayan metin. Kaynakta dolu zorunlu metni eksik **bölüm o dilde çizilmez**; ana bölümde (üst/alt bar, ürün ve kategori bloğu) ve ortak ayarlarda yalnız metni eksik **liste öğesi** (alt bilgi bloğu, güven rozeti) düşer, çünkü ana bölüm sayfadan çıkamaz. İsteğe bağlı metin eksikse o öğe gösterilmez (boş ya da anahtar yok); Türkçesi asla konmaz.
5. **Yayın:** çeviri satırının taslağı tasarımla birlikte yayımlanır: `approved` satırın taslağı, yayımlanan belgede olmayan bölümlerden arındırılarak `published`'a geçer; onaylı olmayan satırın önceki yayını aynı biçimde arındırılıp kalır. Yayın kaydı (`storefront_layout_revision.texts`) o anki bütün dillerin metinlerini saklar; kayıtlı görünüm (`storefront_design.texts`) için sütun açıldı.
6. **Okuma:** `GET /store/storefront-layout?locale=en` belgeyi metin haritasıyla dile çevirip bugünkü hidrasyondan geçirir ve `translation: { locale, pages, incomplete }` ekler; Türkçe cevap bayt bayt aynıdır (anahtar eklenmez). Sayfa tamamlığı (`layoutPagesComplete`): sayfanın her parçası tam **ve** metni olan sayfada en az bir metin verilmiş; `shell` (üst bilgi, alt bilgi, ortak ayarlar) her sayfaya katılır. Vitrin `isPageComplete(locale, page)` ile okur (C8 indeks kapısı).
7. **Yazma:** `POST /admin/storefront-layout/texts?locale=en` haritayı bütün olarak alır; her değer kaynağın kendi şemasıyla (uzunluk, temiz metin, `{belirteç}`, zengin metin izin listesi) denetlenir, zengin metindeki görseller kaynağınkilerden olmalıdır (yapı tek). Tasarımda olmayan anahtarlar atılır. İnsanın kaydı `approved`'dır, istenirse `draft`/`pending_review` (K14).

8. **Bağlantı adları (K22):** `resolveLinks(…, locale)` başka dilde kaydı o dilin url-registry yolundan açar (yoksa bağlantı kırık sayılır, gösterilmez) ve kaydın ya da yasal metnin **adını vermez** (adlar varsayılan dildedir). Etiketi boş bağlantı o dilde yalnız vitrinin kendi adını alabildiği yerde (sistem sayfası, temanın kendi düğme metni) görünür; Türkçe ad ve Türkçe yol İngilizce sayfaya girmez.
9. **Geri yükleme ve kayıtlı görünüm:** yayın geri yüklenince o yayının `texts`'i, kayıtlı görünüm uygulanınca görünümün `texts`'i dillerin taslağı olur (`approved`; insan, yayında olmuş ya da saklanmış metni geri getirdi). Görünüm kaydedilirken (elle ya da otomatik) dillerin o anki taslakları `storefront_design.texts`'e yazılır. `texts`'i boş (C5 öncesi) yayın ya da görünüm dillerin taslağına dokunmaz. "Taslağı at" dillerin taslağına dokunmaz (otomatik kayıt onları saklar).

### Ek C5 (menüler)

Menüler de §1'in kardeş satırını aynı tabloda değil, ayrı tabloda taşır: `storefront_menu_text(menu_id, locale, title, links, translation_status, updated_by)`, `(menu_id, locale)` benzersiz, menüyle birlikte silinir. Neden: (1) Menüler ekranı her kayıtta menünün bağlantılarını silip yeniden yazar; bağlantı kimliğine asılan kardeş satır her Türkçe kayıtta kaybolurdu. (2) `location`, `kind`, `menu_id` boş olamaz ve `location` için benzersiz indeks var; çeviri satırı bunları ya kopyalar ya da şema değişir. (3) Menüyü okuyan 15 yer `locale` süzgeci isterdi; biri unutulursa Türkçe değişir.

1. **Anahtar:** bağlantı neyi açıyorsa (`category:pcat_1`, `system:blog`, `url:/kampanya`); aynı yere ikinci bağlantı `#2`; alt bağlantı üstünün `children`'ında. Bağlantı menü içinde yer değiştirince sözcükleri onunla gider; başka yere yöneltilince düşer. Tasarım menü takımını yayımlayınca (`replaceAllMenus`) sözcükler yere (konum + sıra) göre yeni menüye taşınır, geri alma eski hâli (sözcükler dahil) geri koyar.
2. **Zorunlu (`TRANSLATION_MODELS.storefront_menu`, `storefront_menu_item`):** alt bilgi sütununun başlığı; her bağlantının etiketi (yalnız Türkçe etiketi boş sistem sayfası hariç: vitrin o dilde kendisi adlandırır; kaydın Türkçe adı yerine geçmez); `url` türünde adres. Eksik olan bağlantı alt bağlantılarıyla gizlenir; o dilde yolu olmayan kayıt bağlantısı gizlenir; başlıksız alt bilgi sütunu ve bağlantısı kalmayan menü yoktur. Yalnız `approved` satır okunur.
3. **API:** `GET /store/storefront-menus?locale=en` (Türkçe cevap aynı); `GET /admin/storefront-menus?locale=en` her menünün Türkçe kaynağını, o dildeki sözcüklerini, eksik sayısını ve yolu olmayan kaydı (`no_path`) verir; `POST /admin/storefront-menus/:id/texts?locale=en` menünün sözcüklerini bütün olarak yazar (menüde olmayan anahtarlar ve bağlantının almadığı alanlar atılır; uzunluk, temiz metin, güvenli adres denetlenir). Menü kaydı gibi hemen yayındadır.

### Ek docs/27 M3 (toplu e-posta kampanyaları)

Kampanya çevirisi kardeş satır değil, kampanyanın kendi `bulk_message.translations` (jsonb, `{ en: { subject, preheader, body } }`) alanıdır. Neden: kampanya bir içerik kaydı değil bir gönderim kaydıdır (durum, sayılar, tekil `utm_campaign`, alıcı listesi); kardeş satır her listelemeye `locale` süzgeci, durum ve sayılarda ikilik ve `utm` tekilliğinde istisna getirirdi. Kural aynı kalır: dil başına içerik ayrıdır, yapay zekâ taslağı kaydedilmez, kişi kaydedince geçerlidir (K14); dili olmayan alıcıya Türkçe yalnız kampanya `untranslated: source` diyorsa gider (yeni kampanyada varsayılan `skip`). Ayrıntı: docs/27 "M2 mutabakat + M3 dil başına kampanya durumu". SMS kampanyası aynı alanın `sms` anahtarını ve aynı politikayı kullanır; ret satırı alıcının dilindedir (yoksa Türkçe). Kampanyadaki ürün kartının adı ve yolu bu ADR'nin kuralıyla okunur: kayıt o dilde tam ve yolu varsa o dilde, yoksa Türkçe ad ve Türkçe yol birlikte (docs/27 "M3 dil başına kampanya kalanları").

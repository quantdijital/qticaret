# Uygulama simgeleri

> Kaynak: panel PWA simgesi (`origin/oguzhan/panel-pwa`, `apps/panel/public/icons/icon-512.png`, commit 84dbae021): mavi zeminde beyaz "Q" (halka + yuvarlak uçlu kuyruk). Depoda bu işaretin vektör kaynağı yoktu; aynı geometri vektör olarak yeniden çizildi (`ikonlar/ikon-kaynak.svg`) ve PNG'ler bu geometriden üretildi. 512 px PWA simgesiyle yan yana karşılaştırıldı; oranlar aynı.
> Renk: `#2f6feb` (panelin `theme-color`'ı ve PWA simgesinin zemini), işaret `#ffffff`. Satış sitesindeki mürekkep indigo (`#1f2a6b`) yönetim uygulamasında kullanılmadı: kullanıcı ana ekranda panelin tanıdık simgesini görsün.

## Dosyalar (`docs/uygulama-magazasi/ikonlar/`)

| Dosya | Boyut | Nerede kullanılır | Özellik |
|---|---|---|---|
| `ikon-kaynak.svg` | 1024 birim | Ana vektör kaynak; Xcode Icon Composer ve Android Studio Image Asset'e verilir | Tam kare, köşesiz (köşeyi mağaza/sistem keser) |
| `app-store-1024.png` | 1024 × 1024 | Xcode `AppIcon` (tek boyut) → App Store simgesi | RGB, **alfa yok**, köşe yuvarlatması yok, sRGB |
| `play-store-512.png` | 512 × 512 | Play Console → Ana mağaza girişi → Uygulama simgesi | Tam kare (Play köşeyi ve gölgeyi kendisi uygular), 8 KB |
| `android-on-plan.svg` | 1024 birim (= 108 dp) | Uyarlanabilir simgenin ön katmanı ve tek renk katmanı için vektör kaynak | Saydam zemin, işaret 0,9 ölçekte |
| `android-adaptive-foreground-432.png` | 432 × 432 (108 dp @ xxxhdpi) | `res/mipmap-*/ic_launcher_foreground` | Saydam zemin, beyaz işaret; işaret genişliği 218 px ≈ 54 dp (güvenli alan 66 dp, en az 48 dp önerilir) |
| `android-adaptive-background-432.png` | 432 × 432 | `res/mipmap-*/ic_launcher_background` (ya da düz renk `#2f6feb`) | Düz mavi |
| `android-adaptive-monochrome-432.png` | 432 × 432 | `<monochrome>` katmanı (Android 13+ temalı simgeler) | Ön katmanla aynı; sistem yalnız alfa kanalını kullanır |

## Uygulamaya koyma

**iOS (Xcode):** `Assets.xcassets/AppIcon` → "Single Size" → `app-store-1024.png`. İsteğe bağlı koyu ve renklendirilmiş (tinted) görünümler: koyu için zemin `#0b1220`, işaret `#2f6feb`; renklendirilmiş için saydam zeminde beyaz işaret (sistem renklendirir). iOS 26 cam görünüm için `ikon-kaynak.svg` Icon Composer'a katman olarak (zemin + işaret ayrı) verilebilir. Bunlar ilk sürüm için şart değildir.

**Android (Capacitor projesi):** Android Studio → `app` → New → Image Asset → Launcher Icons (Adaptive and Legacy): Foreground = `android-on-plan.svg` (Asset type: Image, ölçek %100, kırpma yok), Background = Color `#2f6feb`; "Monochrome" sekmesinde aynı SVG. Araç bütün yoğunlukları ve eski (legacy) simgeleri üretir. PNG'ler, araç kullanılmadan elle yerleştirmek için yedektir.

**Bildirim simgesi (Android):** küçük durum çubuğu simgesi tek renk ve saydam olmalıdır; `android-on-plan.svg`'den Image Asset → Notification Icons ile üretilir (Capacitor push yapılandırmasında `smallIcon`). PWA'daki `badge-96.png` ile aynı rol.

## Yeniden üretme

PNG'ler bağımlılıksız küçük bir Node betiğiyle (yalnız `node:zlib`) mesafe alanı yöntemiyle kenar yumuşatmalı çizildi; geometri SVG'lerdekinin aynısıdır: 1024 birimlik karede halka merkezi (499,5; 499,5), orta yarıçap 225, çizgi kalınlığı 98; kuyruk (603,5; 603,5) → (749,5; 749,5), yuvarlak uç. Değişiklik gerekirse SVG düzenlenir ve PNG'ler SVG'den dışa aktarılır (Figma, Inkscape ya da `rsvg-convert -w 1024 ikon-kaynak.svg -o app-store-1024.png`; App Store dosyasında alfa kalmamasına dikkat: `sips -g hasAlpha`).

## Eksik / sahibin kararı

- **Marka işareti kesin değil:** satış sitesinde marka adı geçici ("Q-Ticaret", `store_name`), ayrı bir logo dosyası yok. Bu simge PWA ile tutarlı geçici çözümdür. Kalıcı logo gelirse gereken: vektör (SVG) işaret, tek renk sürümü ve tercihen 1:1 kare yerleşimde, kenarlardan en az %20 boşluklu hâli; bu dosyadaki çıktılar aynı adlarla yeniden üretilir.
- Uygulama adında "Panel" var; simgede yazı yok (küçük boyutta okunmaz, Apple da önermez).

## Kaynaklar

- Apple HIG, App icons (1024 × 1024, köşesiz kare, saydamlık yok, koyu/renklendirilmiş görünümler): <https://developer.apple.com/design/human-interface-guidelines/app-icons>
- Android, uyarlanabilir simgeler (108 dp katman, 66 dp güvenli alan, en az 48 dp işaret, tek renk katman): <https://developer.android.com/develop/ui/views/launch/icon_design_adaptive>
- Google Play simge özellikleri (512 × 512, 32 bit PNG, 1 MB): <https://developer.android.com/google-play/resources/icon-design-specifications>
- Play Console görsel varlıklar: <https://support.google.com/googleplay/android-developer/answer/9866151>

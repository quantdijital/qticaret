# Ekran görüntüleri planı

> Görüntüler demo mağazadan (`inceleme-notlari.md` §2) alınır: sahte müşteri, sahte adres, gerçek kişi verisi yok. Açık tema, Türkçe arayüz (İngilizce liste için aynı sahneler İngilizce arayüzle). Panelin geliştirici rozetleri ve test mağazası adı görünmez; satış sitesi görsellerindeki ayıklama kuralı burada da geçerli (`docs/gecis/qticaret-site/README.md` "Görseller").

## 1. Gerekli boyutlar

### App Store (iPhone)

| Ekran sınıfı | Örnek cihaz (Simulator) | Dikey boyut (px) | Durum |
|---|---|---|---|
| iPhone, Dynamic Island, orta ekran (6,3") | iPhone 17 Pro / iPhone 16 Pro | **1206 × 2622** (ya da 1179 × 2556) | **Zorunlu** (Apple'ın tek zorunlu iPhone sınıfı) |
| iPhone, Dynamic Island, büyük ekran (6,9") | iPhone 17 Pro Max / iPhone 16 Pro Max | **1320 × 2868** (ya da 1290 × 2796, 1260 × 2736) | Önerilen: verilmezse Face ID büyük ekran görüntüleri ölçeklenir; biz ikisini de veririz |
| iPhone, Face ID, büyük ekran (6,5") | — | 1284 × 2778 / 1242 × 2688 | Gerekmez (6,9" verildiği için) |

- Sayı: en az 1, en çok 10; biz **6** (her dil için). Biçim PNG ya da JPEG; **saydamlık (alfa kanalı) olmamalı**.
- **iPad: ilk sürümde desteklenmez (öneri).** Xcode'da hedef cihaz yalnız iPhone (`TARGETED_DEVICE_FAMILY = 1`). Gerekçe: panel telefona göre denetlendi (390 px), iPad düzeni ayrıca test ve 13" ekran görüntüsü ister; iPad desteklenirse 13" görüntü zorunlu olur. iPhone uygulaması iPad'de uyumluluk kipinde yine çalışır. İkinci sürümde değerlendirilir.
- **iPhone Duo:** Apple'a göre Nisan 2027'den sonra iOS 27.1 SDK ile derlenen uygulamalar için Duo görüntüleri de zorunlu olacak; ilk sürümü etkilemez, sonraki SDK geçişinde bakılır.

### Google Play (telefon)

| Varlık | Boyut | Durum |
|---|---|---|
| Telefon ekran görüntüsü | Dikey 9:16 ya da uzun ekran; her kenar 320–3840 px, uzun kenar kısa kenarın en çok 2,3 katı; öneri için en az **1080 × 1920** | **Zorunlu** (en az 2, en çok 8; biz 6) |
| Öne çıkan görsel (feature graphic) | **1024 × 500**, JPEG ya da 24 bit PNG (alfa yok) | **Zorunlu** |
| Uygulama simgesi | 512 × 512, 32 bit PNG, en çok 1 MB | Zorunlu (`ikonlar/play-store-512.png`) |
| Tablet görüntüleri | 7" ve 10" | İlk sürümde yok (yalnız telefon) |

- Pixel 9 öykünücüsü 1080 × 2424 verir (oran 2,24 ≤ 2,3; uygun). Öneri listelerine girmek için en az dört görüntü 1080 × 1920 ve üstü olmalı: 6 görüntü bunu karşılar.
- **Öne çıkan görsel:** düz `#2f6feb` zemin, solda beyaz Q işareti (`ikonlar/ikon-kaynak.svg`'den), sağda "Quant Ticaret Panel" ve altında "Mağazanı telefondan yönet" (Plus Jakarta Sans, beyaz). Telefon çerçevesi ya da ekran görüntüsü konmaz (Play, görselin üstüne oynat düğmesi ve ad koyabilir; önemli içerik ortadaki güvenli alanda kalır). Tasarım aracında (Figma) hazırlanır; bu PR'da üretilmedi.

## 2. Altı ekran ve başlıkları

Sıra mağaza sayfasındaki sıradır; ilk üçü aramada görünen kısımdır, en güçlü iş en başta.

| # | Ekran (demo mağazada) | Başlık (TR) | Caption (EN) |
|---|---|---|---|
| 1 | Kilit ekranında üç bildirim: "Yeni sipariş #1042 · 1.250 ₺", "İade talebi #1038", "Stok azaldı: Şef bıçağı 21 cm" (yalnız numara, tutar, ürün adı; müşteri adı yok) | **Yeni siparişten anında haberin olsun** | **Know about new orders instantly** |
| 2 | Sipariş detayı: ürünler, kargo bilgisi, altta yapışık "Kargoya ver" adım çubuğu | **Siparişi hazırla, tek dokunuşla kargoya ver** | **Pack and ship in one tap** |
| 3 | Ürün hızlı düzenleme: stok ve fiyat alanları açık, "Kaydet" | **Stoğu ve fiyatı saniyeler içinde güncelle** | **Update stock and prices in seconds** |
| 4 | Barkod okuma: kamera görünümü, çerçevede EAN-13 etiket, altta bulunan ürün kartı | **Barkodu okut, ürün karşında** | **Scan a barcode, see the product** |
| 5 | Günlük özet: bugünün satışı, sipariş sayısı, bekleyen işler (kargolanacak, iade talebi) | **Günün özeti tek ekranda** | **Your day at a glance** |
| 6 | Mağaza seçimi (iki mağaza listeli) ve Face ID istemi | **Birden çok mağaza, Face ID ile güvenli giriş** | **Several shops, secure Face ID sign-in** |

- Android'de 6. başlık: "Birden çok mağaza, parmak izi ile güvenli giriş" / "Several shops, secure biometric sign-in"; görüntüde Android biyometrik istemi.
- Görüntü düzeni: üstte başlık (marka mavisi `#2f6feb` zemin, beyaz Plus Jakarta Sans, 2 satırı geçmez), altında ekran görüntüsü. Cihaz çerçevesi isteğe bağlı; kullanılırsa Apple'ın resmî çerçeveleri. Başlıklar uygulamada olmayan bir şeyi vaat etmez (Apple 2.3.3, 2.3.7).
- Barkod ya da Face ID ilk sürüme girmezse ilgili ekran çıkarılır, yerine "Müşterinin siparişleri ve iletişim mesajları" ("Müşterilerin ve mesajların elinin altında" / "Customers and messages at hand") konur.

## 3. Nasıl çekilir

### iOS Simulator (macOS, Xcode)

1. Uygulamayı demo mağazaya bağlı derle; Simulator'da **iPhone 17 Pro Max** ve **iPhone 17 Pro** (ya da 16 Pro Max / 16 Pro) aç. Simulator görüntüsü cihazın gerçek çözünürlüğündedir (1320 × 2868 ve 1206 × 2622).
2. Durum çubuğunu sabitle (saat 9:41, tam pil, tam çekim):
   `xcrun simctl status_bar booted override --time "9:41" --batteryState charged --batteryLevel 100 --cellularMode active --cellularBars 4 --wifiBars 3`
3. Dili ayarla: Simulator → Settings → General → Language & Region → Türkçe (İngilizce set için English).
4. Görüntü al: `xcrun simctl io booted screenshot 01-bildirim.png` (ya da Simulator'da ⌘S).
5. **Kilit ekranı bildirimi (1. ekran):** bir `.apns` dosyası (aps.alert başlık ve gövde + `"Simulator Target Bundle": "com.quantdijital.panel"`) hazırla, `xcrun simctl push booted com.quantdijital.panel bildirim.apns` ile gönder, `⌘L` ile kilitle, görüntü al. Gerçek bildirim metinleri `lib/notifications/messages.ts` kataloğundan alınır.
6. **Barkod (4. ekran) ve Face ID istemi (6. ekran):** Simulator'da kamera yoktur. 4. ekran gerçek iPhone 16/17 Pro Max'ta çekilir (yan tuş + ses açma; görüntü cihaz çözünürlüğündedir), 6,3" sınıfı için iPhone 16/17 Pro'da. Face ID istemi Simulator'da Features → Face ID → Enrolled ile görünür.
7. Saydamlık kontrolü: `sips -g hasAlpha *.png`; `yes` çıkarsa `sips -s format jpeg` ile JPEG'e çevir ya da tasarım aracından alfasız dışa aktar.

### Android Emulator (Android Studio)

1. **Pixel 9** (1080 × 2424) öykünücüsünü API 36 imajıyla aç; dili Türkçe yap.
2. Demo kipiyle durum çubuğunu temizle:
   `adb shell settings put global sysui_demo_allowed 1`
   `adb shell am broadcast -a com.android.systemui.demo -e command enter`
   `adb shell am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0941`
   `adb shell am broadcast -a com.android.systemui.demo -e command battery -e level 100 -e plugged false`
   `adb shell am broadcast -a com.android.systemui.demo -e command notifications -e visible false`
3. Görüntü al: `adb exec-out screencap -p > 01-bildirim.png`
4. Bildirim ekranı için demo mağazada "Deneme bildirimi gönder" ya da vitrinden havale ile sahte sipariş; bildirim gölgesi açıkken çekilir.
5. Barkod ekranı için öykünücünün sanal sahnesine (Extended controls → Camera → Virtual scene) barkod görseli yerleştirilebilir; olmazsa gerçek Android telefonda çekilir.
6. İş bitince: `adb shell am broadcast -a com.android.systemui.demo -e command exit`

### Son işlem

- Başlıklı kareler tasarım aracında (Figma) iki boyut için ayrı ayrı (1320 × 2868, 1206 × 2622) ve Play için (1080 × 1920 ya da 1080 × 2424) dışa aktarılır.
- Dosya adları: `ios-69-01-bildirim.png` … `ios-63-06-giris.png`, `android-01-bildirim.png` …; ekran görüntüleri depoya girmez (boyut), sahibin tasarım klasöründe durur.

## Kaynaklar

- App Store Connect, ekran görüntüsü özellikleri (zorunlu sınıf, boyutlar, 1–10 adet, biçim, alfa yok, iPad şartı, iPhone Duo notu): <https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications>
- Play Console, görsel varlıklar (ekran görüntüsü, öne çıkan görsel, simge): <https://support.google.com/googleplay/android-developer/answer/9866151>
- `xcrun simctl` (status_bar, io screenshot, push): `xcrun simctl help` (Xcode ile gelir)
- Android sistem arayüzü demo kipi: <https://android.googlesource.com/platform/frameworks/base/+/master/packages/SystemUI/docs/demo_mode.md>
- App Review Guidelines 2.3 (doğru meta veri): <https://developer.apple.com/app-store/review/guidelines/#accurate-metadata>

# Marka: Quant Ticaret

Platformun kendi markası (mağazaların değil): yönetici uygulamasının simgesi, açılış ekranı ve
yazı logosu. Dosyalar yazı tipine bağlı değildir; harfler yola (path) çevrilmiştir.

## Dosyalar

| Dosya | Ne |
|---|---|
| `wordmark-light.svg` | "QUANT / TİCARET" yazı logosu, açık zemin için (mürekkep harfler) |
| `wordmark-dark.svg` | Aynısı, koyu zemin için (beyaz harfler) |
| `isaret.svg` | Yalnız "Q/" işareti, saydam zemin, açık zemin için |

Uygulama simgesi, açılış ekranı ve bildirim simgesinin kaynakları `apps/panel-app/assets/`
altındadır; yeniden üretme yolu `apps/panel-app/README.md` › "App icon and splash".

## Renkler

| Ad | Değer | Kullanım |
|---|---|---|
| Mürekkep | `#131311` | Harfler (açık zeminde), koyu zemin |
| Turuncu | `#EE4E29` | Eğik çizgi; Android bildirim rengi (`@color/notification_accent`) |
| Beyaz | `#FFFFFF` | Simge ve açılış ekranı zemini; koyu zeminde harfler |

## Yazı tipi ve lisans

- **Hanken Grotesk ExtraBold (800)**, © 2021 The Hanken Grotesk Project Authors
  (https://github.com/marcologous/hanken-grotesk). Google Fonts'taki sürüm
  (Fontsource `@fontsource-variable/hanken-grotesk` 5.3.1 üzerinden alındı).
- Lisans: **SIL Open Font License 1.1** (https://openfontlicense.org). Ticari kullanım, logo ve
  uygulama simgesi serbesttir; yazı tipinin kendisi tek başına satılamaz. Logolar yola çevrilmiş
  çizimdir, yazı tipi dosyası dağıtılmaz.
- İlk taslaklar Helvetica Neue Bold ile çizilmişti; o yazı tipi macOS ile gelir ve ticari logo
  için lisanslı değildir. Hanken Grotesk, gövde kalınlığı ve Q'nun kuyruğu (çanağı çapraz kesen
  kısa çubuk) bakımından en yakın OFL seçeneği olduğu için seçildi (Inter, Inter Tight, Geist,
  Public Sans, Instrument Sans ile yan yana karşılaştırıldı).

## Ölçüler

- Eğik çizgi: eğim 0,40 (düşeyden 21,8°), yatay kalınlığı büyük harf yüksekliğinin 10/56'sı,
  boyu büyük harf yüksekliğinin 74/56'sı; alt ucu taban çizgisinde.
- Yazı logosu: büyük harf yüksekliği 56, taban çizgisi 74, tuval yüksekliği 80 birim. "QUANT" ile
  çizgi arası 19, çizgi ile "TİCARET" arası 10 birim. İ'nin noktası gövde genişliğinde, 0–12
  arası dikdörtgen.
- Uygulama simgesi: işaret simgenin ortasında, genişliği %65; Android uyarlanabilir simgede
  işaret 66dp'lik güvenli dairenin içinde, görünen 72dp'nin yine %65'i.
- Bildirim simgesi (Android): tek renk siluet, beyaz, saydam zemin; renk sistemce verilir.

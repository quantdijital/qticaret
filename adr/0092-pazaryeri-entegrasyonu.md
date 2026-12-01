# ADR-0092: Pazaryeri entegrasyonu: kanal modeli, sipariş tutarı istisnası, stok tek kaynak, webhook güvenliği

- **Durum:** Önerildi (Oğuzhan, 2026-12-01)
- **Tarih:** 2026-12-01
- **İlgili:** docs/entegrasyonlar/pazaryeri.md (plan, PR sırası §12, kararlar §13); adr/0027 ve adr/0061 §4.4 (zarflı sır saklama, `integration-credentials`); adr/0012 (özellik bayrakları, `owner: platform`); docs/04 (güvenlik tabanı, redaksiyon, `lib/clients`); docs/kvkk-envanter.md; F19 ilk maddesi (docs/03), docs/20 §2.
- **Dayanak:** sahip (2026-12-01): önce Trendyol, her mağaza kendi anahtarıyla ("SelfIntegration"), resmi entegratör kaydı sonra; iki kargo yolu, iki fatura yolu; stok tamponu ayar, varsayılan 0; Büyüme paketi.

## Bağlam

- Rakipler (ikas, Ticimax, IdeaSoft) pazaryerini tek stok ve kanal bazında rapor ile sunar; bizde yok.
- Trendyol API'si Basic auth (API key + secret) ve satıcı numarası ister; `User-Agent: <sellerId> - <Entegratör adı>` zorunludur (`SelfIntegration` kendi entegrasyonu olan satıcı için), yoksa 403. Oran sınırı grup bazında ve satıcı katmanına göre değişir. Webhook yalnız sipariş paketleri içindir, HMAC imzası yoktur (`x-api-key` ya da Basic), teslim en az bir kezdir.
- Altın kural 5: fiyat ve tutar istemciden alınmaz, sunucuda hesaplanır.

## Karar

1. **Kanal modeli.** Her pazaryeri bir Medusa **sales channel**'dır. İçe alınan sipariş bu kanalla açılır; raporlar, filtreler ve rozetler kanal üzerinden çalışır. Kanal ayarları (`enabled`, fiyat kuralı, stok tamponu, kargo ve fatura yolu) `modules/marketplace`'in `marketplace_channel` satırındadır; sır orada tutulmaz. Kod sektöre özel yazılmaz; kategori ve özellik eşlemesi veridir. Kanaldan bağımsız `MarketplaceAdapter` arayüzü Trendyol'dan çıkar, ikinci pazaryeri (Hepsiburada) gelince genelleşir; peşin soyutlama yapılmaz.
2. **Sipariş tutarı istisnası.** Pazaryeri siparişinin satış fiyatı, indirimi ve toplamı **pazaryerinin API'sinden** gelir ve olduğu gibi yazılır; kanal fiyat kuralıyla yeniden hesaplanmaz. Ödeme "pazaryeri tahsil etti" anlamında elle ve yakalanmış bir ödeme kaydıdır. **Bu altın kural 5'i bozmaz:** kuralın amacı tarayıcıdan ya da mağaza dışından gelen, kullanıcının değiştirebileceği tutara güvenmemektir. Burada tutar istemciden gelmez; sunucumuz, mağazanın kendi kimlik bilgileriyle, TLS üzerinden ve sabit taban adrese yaptığı çağrıyla okur. Tutarın sahibi pazaryeridir: alıcıdan o tahsil eder, hakedişi o öder; bizim yeniden hesaplamamız gerçeği değil kendi tahminimizi yazar. Webhook gövdesindeki tutar kullanılmaz (aşağıda 4). Bizden pazaryerine giden fiyat ise kurala uyar: varyantın TRY fiyatından sunucuda hesaplanır (`satış = yuvarla(temel × (1 + %/100) + sabit)`).
3. **Stok tek doğruluk kaynağı bizim envanterdir** (Medusa inventory + `stock-ledger`). Pazaryerine giden değer `max(0, satılabilir − stock_buffer)`; her gönderimde envanterden yeniden okunur, olay yükü taşınmaz; kanal başına sıraya alınır. Pazaryerindeki satış sipariş olarak içeri gelir, rezervasyon açılır, düşen stok bütün kanallara yayılır. Pazaryerinde elle yapılan stok ya da içerik değişikliği bir sonraki gönderimde ezilir; panel bunu açıkça yazar.
4. **Webhook güvenliği.** Uç `POST /hooks/trendyol/:token`; `x-api-key` başlığı sunucunun ürettiği ve zarfla saklanan anahtarla sabit zamanlı karşılaştırılır. `webhook` hız profili ve `webhook-events` ile tekrar tanıma kullanılır. İmza olmadığı için **gövde yalnız ipucudur**: paket numarası alınır, paket API'den yeniden okunur; tutar, alıcı ve durum gövdeden yazılmaz. Webhook kaçarsa periyodik çekme (poll) güvenlik ağıdır; ikisi aynı paketi getirse de `marketplace_order` (`channel`, `remote_package_id`) tekilliği tek sipariş garanti eder. Bayrak kapalıyken uç 404 döner.
5. **İçe alınan alıcı verisi (KVKK).** Alıcının adı, adresi ve telefonu yalnız siparişi yerine getirmek için alınır ve sipariş kaydının saklama süresine tabidir. Müşteri hesabı açılmaz (misafir sipariş), pazarlama izni yoktur, İYS'ye ve kampanya listelerine girmez. Ham API yanıtı ve webhook gövdesi loglanmaz; hata metinleri `providerText` ve logger redaksiyonundan geçer. `docs/kvkk-envanter.md`'ye "pazaryeri alıcısı" satırı sipariş içe alma PR'ında (P5) eklenir.
6. **Mağaza başına kendi kimlik bilgisi (SelfIntegration).** Her mağaza kendi API key, secret ve satıcı numarasını panelden bir kez girer. `integration-credentials`'a `trendyol` sağlayıcısı eklenir: `api_key` ve `api_secret` zarfla mühürlenir, geri okunmaz, log ve hata metnine girmez; `seller_id` ve `test_mode` ayardır ve kimliktir (değişince sırlar yeniden istenir). Kaydetmeden önce sağlık çağrısıyla doğrulanır (`account-check.ts`). `User-Agent`'ın entegratör adı `TRENDYOL_INTEGRATOR_NAME` ortam ayarından okunur, varsayılan `SelfIntegration`; resmi entegratör kaydından sonra geçiş kod değişikliği istemez. `TRENDYOL_BASE_URL` (sahte sunucu) yalnız geliştirme ve testte kabul edilir.
7. **Bayrak.** `marketplaces.trendyol`, `owner: platform`, varsayılan kapalı (pakete bağlı, Büyüme). Kapalıyken hesap bağlanamaz ve sınanamaz (403 `marketplaces.trendyol_not_in_plan`), işler çalışmaz, webhook 404 döner; saklı hesap silinmez, kullanılmaz. Kaldırma açık kalır.
8. **İstemci.** `lib/marketplaces/trendyol`: ortak `lib/clients` (zaman aşımı, 429/502/503/504'te `Retry-After`'a uyan geri çekilmeli yeniden deneme, devre kesici, hata günlüğü) ve üstünde grup bazlı token bucket. Sınırlar ayarlanabilir; varsayılanı en düşük katmandır. Kalıcı 4xx yeniden denenmez.

## Alternatifler

| Seçenek | Neden değil |
|---|---|
| Hazır entegratör (ör. üçüncü taraf pazaryeri yazılımı) | Mağaza başına ek ücret, veri dışarıda, ikas'a karşı farklılaşma kaybolur |
| Pazaryeri siparişini kanal kuralıyla yeniden fiyatlamak | Pazaryerinin tahsil ettiği tutardan sapar; muhasebe ve fatura yanlış olur |
| Stokta pazaryerini de kaynak saymak (iki yönlü) | Çakışma ve fazla satış; tek kaynak ikas ve Shopify kalıbıdır |
| Webhook gövdesine güvenmek | İmza yok; sahte gövde sipariş açabilirdi |
| Platform tek entegratör anahtarı | Trendyol'un entegratör kaydı henüz yok; sahibin kararı önce SelfIntegration |

## Sonuçlar

- Yeni modül `modules/marketplace` (P2) ve migration'ları; işler kanal açıksa çalışır.
- Sipariş yolunda ilk kez "tutarı dışarıdan gelen" sipariş olur: içe alma iş akışı tutarı yalnız API yanıtından alır, testle sabitlenir (P5).
- Güvenlik incelemesi P1, P5, P6, P7 (kargo) ve P8'de zorunludur.
- Vitrin ve SEO etkilenmez; pazaryerine giden açıklama vitrinle aynıysa kopya içerik riski advisor notu olur (docs/14).
- Hepsiburada, N11 ve Amazon TR aynı arayüze yeni sağlayıcı olarak eklenir; her biri önce kendi belgesiyle doğrulanır.

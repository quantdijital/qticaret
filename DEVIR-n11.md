# DEVİR: N11 REST MVP (PR #652, dal `oguzhan/pazaryeri-n11-mvp`)

## Hedef
N11 ilk sürüm, yalnız REST: ilan (create/update, görev sonucu, product-query), stok/fiyat görevi, sipariş içe alma (ortak orders-* akışı), Picking. Güvenlik incelemesi O1–O3 + ucuz düşükler kapatılacak, CI yeşil olunca koordinatöre bildirilecek. **Birleştirme yapılmaz.**

## Commit'ler
- cc9e67f20 adaptör yazma yarısı (listings/tasks/stock-price/fulfillment/order-fields, `packageInvoiced`, `pushAbilityOf`, hesap ayarı shipment_template/preparing_days)
- f8d79cd43 sahte N11 ürün görevleri + `contract-writes.unit.spec.ts`
- 0e56664d8 panel (N11 formu, Ürünler sekmesi gönderim, tr/en)
- 9d20df70b, f96281398 HTTP testi `integration-tests/http/n11-orders-stock.spec.ts`
- 178ebb47c (YEREL, PUSH EDİLMEDİ) güvenlik incelemesi O1–O3 + düşükler

## Kalan adımlar (sırayla)
1. `git push` (yalnız `apps/panel/src/routeTree.gen.ts` değişik kalır; commit'e katma).
2. `bash /tmp/claude-1000/-home-oguzhan-projeler-qticaret/dc55894a-2ee4-4616-9e80-f5ecccd0e726/scratchpad/bekle-dal.sh oguzhan/pazaryeri-n11-mvp <yeni sha>` ön planda. Kırmızıysa `gh api repos/quantdijital/qticaret/actions/jobs/<job>/logs > dosya`, düzelt, tek push. Özellikle bak: tam typecheck (yerelde koşulmadı), HTTP `n11-orders-stock.spec.ts` (yerelde .env.test yok; sipariş alanları/adres, `shelfOf` reserved 1, stok 9 beklentisi).
3. PR gövdesine "Güvenlik incelemesi" tablosu ekle (`gh api -X PATCH repos/quantdijital/qticaret/pulls/652 -f body=@dosya`): O1 kapandı (`BatchPoll.rejectedAll` + `outcomeOf` in `lib/marketplaces/listing.ts`, stock-batches/listings-poll kullanır; PROCESSED ama satırsız/anahtarsız → done:false; test `n11/__tests__/review.unit.spec.ts`), O2 kapandı (fiyatsız satır unitPrice −1 → `moneyHolds` reddi, `orders-rows.ts` satırı yazmaz; indirimler `totalSellerDiscountPrice|sellerDiscount + sellerCouponDiscount`, `totalMallDiscountPrice|mallDiscount`, alan adları F16; paket toplamı ≥0), O3 kapandı (`workflows/marketplace/orders-refresh.ts`: orderQueryByUpdate=false kanalda açık paketler 20'lik dönen dilimle `getOrderPackages`; `readUntil` ile kesilmiş pencere sonrası since ilerler; test `__tests__/orders-refresh.unit.spec.ts`), düşük: anahtar taraması 80 sayfada keserse hata atar (yeniden oluşturma yok). "Sonra" listesi: kalan düşükler (koordinatörün listesindeki diğerleri), Trendyol taramasında aynı kesilme davranışı, görev ret sebeplerinin paneldeki metni.
4. CI yeşilse koordinatöre PR no, sha, CI sonucu bildir. Birleştirme yok.

## Kararlar
- Barkodumuz N11'e `stockCode` olarak gider (ortak anahtar barkod kalsın diye); var olan N11 ilanı satıcının kendi stok koduyla açıldıysa eşleşmez (PR'da açık kalan).
- Kargo şablonu adı hesap ayarında (remoteIdSchema boşluk almadığı için listing_settings'e konmadı).
- `nextPushStep(state, can)` N11'de Picking sonrası durur.

## Yerelde geçen testler
contract + contract-writes, n11 reads/writes/review/orders-bounds, orders-poll/orders-refresh, stock*/listings* workflow birimleri, fulfillment birimleri, panel account-n11 + house-rules. `n11/__tests__/client.unit.spec.ts` iki test yerelde env eksikliğinden düşer (değişiklik öncesi de), CI'da geçmeli.

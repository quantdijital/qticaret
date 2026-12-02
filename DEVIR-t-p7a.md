# DEVİR: PR #646 güvenlik incelemesi düzeltmeleri (T-P7a), dal `oguzhan/pazaryeri-t-p7a`

Bağlam sınırı nedeniyle durdu. Düzeltmeler tek commit'te (bu notla birlikte) push edildi; CI sonucu BEKLENMEDİ.

## Önceki durum
PR #646 açık; `202e4cda7`'de CI yeşildi. İnceleme: 2 orta (O1, O2) + 4 düşük (D1–D4). Birleştirme yapılmayacak.

## Bu commit'te yapılanlar
- **O1:** `apps/backend/src/api/http/marketplace-package-routes.ts`: yol `originalUrl` üzerinden küçük harfe çevrilip `i` bayraklı regex ile okunuyor (`isOrderFulfillmentPath`, `isBareFulfillmentPath`). Diğer guard'lara bakıldı: `marketplace-order-guard.ts` ve `core-return-routes.ts` yol regex'i kullanmıyor (Express matcher'ı zaten büyük/küçük harf duyarsız); etkilenmiyor.
- **D4:** aynı dosyada `POST /admin/fulfillments` da guard'da: gövdedeki `order_id` pazaryeri siparişiyse 409 `marketplaces.ship_whole_package`. Etkisi: Medusa'nın `createFulfillmentWorkflow`'u siparişe bağlamadan kargo kaydı açar (`order.fulfillment_created` yaymaz), bizim taşıyıcı sağlayıcısı da çalışabilirdi; kapatıldı.
- **O2:** Medusa 2.22 `addShippingMethodToCartWorkflow` → `listShippingOptionsForCartWithPricingWorkflow` bağlamı `enabled_in_store: "true"` ile süzer, `validateCartShippingOptionsStep` listede olmayan seçeneği "Shipping Options are invalid for cart." (400) ile reddeder. Çekirdek koruyor; ek guard yok. Yeni HTTP testi `apps/backend/integration-tests/http/marketplace-shipping-option.spec.ts` (listede yok, sepete eklenemez 4xx, toplam değişmez) — CI'da DOĞRULANMADI.
- **D1:** `lib/marketplaces/fulfillment.ts`: `PUSH_ATTEMPTS_MAX = 8`, `PUSH_PARKED_AT` (9999-12-31), `isPushParked`, `pushRetryAfter(attempts, at, permanent)`; `fulfillment-run.ts` kalıcı retlerde (`!issue.transient`) ve 8. denemede durduruyor (sorun kaydı zaten düşüyor). Yeniden deneme: yeni rota `POST /admin/orders/:id/marketplace-packages/retry` (`workflows/marketplace/fulfillment-retry.ts`, kanal kilidi altında `push_attempts=0`, `push_retry_after=null`), plan-guard açık listesi + izin testi güncel; GET yanıtında `parked`; panel kartında "Yeniden dene" düğmesi ve "Durdu" satırı (tr/en). Panelden yeni bir adım kuyruğa alınması da durmuş paketi yeniden açar (`queueLocked` `push_retry_after: null`).
- **D2:** `fulfillment-push.ts`: önce pazaryeri çağrısı (`sendPackageStepStep`), sonra satır işareti (`markPackagePushedStep`, satırı yeniden okur). Çökmede adım kaybolmaz; en kötü ihtimal çift gönderim, bir sonraki sipariş okumasında pazaryeri aşaması "gönderildi" sayılır (`nextPushStep`). F16'da Trendyol'un aynı durumu ikinci kez reddedip etmediği doğrulanmalı.
- **D3:** `fulfillment-queue.ts` `queueLocked`: iptal edilmiş fulfillment'a bağlı pakete yeni fulfillment bağlanır, `label_stored_at` sıfırlanır (etiket yeni koliye).
- Birim testler: `src/api/http/__tests__/marketplace-package-routes.unit.spec.ts` (yeni), `lib/marketplaces/__tests__/fulfillment.unit.spec.ts` (+1), permissions, plan-guard: 540 geçti. Panel `marketplace-package-card.spec.tsx`: 5 geçti.

## Kalan adımlar (sırayla)
1. CI'yı bekle: `bash /tmp/claude-1000/-home-oguzhan-projeler-qticaret/dc55894a-2ee4-4616-9e80-f5ecccd0e726/scratchpad/bekle-dal.sh oguzhan/pazaryeri-t-p7a <head-sha>` (ya da `timeout 175 gh run watch <run> --exit-status` döngüsü). Özellikle: backend build (tipler: `fulfillment-push.ts` adım girdileri, `fulfillment-queue.ts` `fulfillment_id: ... ?? null`), lint, `marketplace-shipping-option.spec.ts` (sepet `storefront.salesChannelId` ile açılıyor; ürün `shop.salesChannelId`'de — farklı çıkarsa sepeti `shop.salesChannelId` ile aç), `trendyol-fulfillment.spec.ts`.
2. Kırmızıysa düzelt, tek push.
3. PR gövdesine "Güvenlik incelemesi" tablosu ekle (`gh api -X PATCH repos/quantdijital/qticaret/pulls/646 -f body=@dosya` değil; gövdeyi dosyaya yaz, `--field body=@...` yerine `gh api -X PATCH ... -F body=@dosya`). Satırlar: O1/O2/D1/D2/D3/D4 → yukarıdaki kapanışlar. Mevcut gövde: `gh pr view 646 --json body -q .body`.
4. `docs/entegrasyonlar/pazaryeri.md` §6 T-P7a paragrafına kısa ek: durma (8 deneme / kalıcı ret, "Yeniden dene"), çağrı-önce-işaret sırası, F16: çift durum gönderiminin Trendyol yanıtı.
5. Bu devir notunu sil (`git rm DEVIR-t-p7a.md`), commit, push. Birleştirme YAPILMAZ.

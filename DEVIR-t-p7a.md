# DEVİR: T-P7a (Trendyol paket durumu + kargo), dal `oguzhan/pazaryeri-t-p7a`

Bağlam sınırı nedeniyle durdu. PR henüz AÇILMADI.

## Hedef
Pazaryeri T-P7a: Picking / Invoiced (fatura no) / kendi taşıyıcı takip no / anlaşmalı kargo etiketi; kanal ayarı `fulfillment_mode`; kısmi gönderim reddi; hatalar ortak sorun servisine; sahte Trendyol uçları; HTTP entegrasyon testi; panel (kargo modu ayarı + sipariş ekranında paket durumu satırı). Fatura linki/e-fatura numarası (T-P7b) ve iptal/iade (T-P8) kapsam dışı.

## Yapılanlar (commit'ler)
- `c8135a9ad` adapter yazma imzaları (`PackageRef`, `LabelResult`, `carrierName`), `lib/marketplaces/fulfillment.ts` (nextPushStep, modlar, desenler), `lib/marketplaces/trendyol/fulfillment.ts` (PUT shipment-packages Picking/Invoiced, update-tracking-number, common-label POST+GET), rate grubu `package_write`, `listing_settings.fulfillment_mode` (varsayılan `marketplace_label`), migration `Migration20261204100000` + snapshot (marketplace_package: carrier_name, push_target, invoice_number, own_tracking_number, push_attempts, push_retry_after, push_error, label_stored_at + index), orders-rows carrier_name yazar.
- `f61f5ca1c` workflows/marketplace: `fulfillment-queue.ts` (kuyruğa alma, panelden), `fulfillment-push.ts` (workflow: satır işaretle [telafili] → pazaryeri çağrısı son adım), `fulfillment-label.ts` (etiket: Trendyol ZPL + bizim çizdiğimiz PDF → `storeShipmentLabelStep`), `fulfillment-run.ts` (kanal kilidi `fulfillment`, geri çekilme 2→60 dk, 3. denemede/kalıcı hatada/24 sa içinde `fulfillment_push_failed`, 401/403 `noteCallFailed`), `fulfillment-events.ts` + `subscribers/marketplace-fulfillment.ts` (`order.fulfillment_created` → picking, `shipment.created` → takip no), `jobs/marketplace-fulfillment-push.ts` (2 dk), `forEachOrderChannel` "fulfillment", `SYNC_INTERVALS.fulfillment`, kısmi gönderim reddi (`steps/whole-package.ts` ship-order'da + `api/http/marketplace-package-routes.ts` Medusa `POST /admin/orders/:id/fulfillments` 409), rotalar `GET/POST /admin/orders/:id/marketplace-packages[/picking|/invoice]`, izin (operations) + plan-guard açık listesi + izin envanteri testi, hata mesajları tr/en, `CHANNEL_CAPABILITIES` (registry), listing-settings GET/POST `fulfillment_modes` + desteklenmeyen mod 400, sahte Trendyol `packages.ts` (+ `packageWrites`, `assignTracking`, `touch`, `cargoProviderName`).
- `d4a0a39bb` birim testleri: `lib/marketplaces/__tests__/fulfillment.unit.spec.ts`, `lib/marketplaces/trendyol/__tests__/fulfillment.unit.spec.ts`; subscriber-policy'ye `marketplace-fulfillment: run`.
- Son commit (bu not ile): `integration-tests/http/trendyol-fulfillment.spec.ts` — DOĞRULANMADI (yerelde entegrasyon koşulmaz).

## Koşulan testler (yerel, --maxWorkers=2)
fulfillment (2 dosya), stock-price, permissions, plan-guard routes, trendyol orders/rate-limit, contract, orders-rows, subscriber-policy: geçti. `adapter.unit.spec.ts` yerelde env eksikliğinden (DATABASE_URL vb.) düşüyor; değişiklikten bağımsız görünüyor, CI'da bak.

## Açık riskler / kalan adımlar (sırayla)
1. **En büyük risk:** T-P5 pazaryeri siparişinde shipping method yok (adr/0092 ek: "Kargo yöntemi siparişe T-P7c'de eklenir"). `shipOrderWorkflow` → `createOrderFulfillmentWorkflow` shipping method/option olmadan hata verebilir. `node_modules/.pnpm/@medusajs+medusa@2.22.7_*/node_modules/@medusajs/core-flows/dist/order/workflows/create-fulfillment.js` içinde doğrula. Gerekirse: içe almada siparişe sıfır tutarlı bir "pazaryeri kargosu" shipping method eklemek (T-P7c işi) ya da entegrasyon testindeki ship adımlarını şimdilik `order.fulfillment_created`/`shipment.created` olaylarını doğrudan tetikleyerek (`onFulfillmentCreated`/`onShipmentCreated` çağrısı + elle oluşturulmuş fulfillment) yazmak. Karar sahibine/ana oturuma sorulabilir.
2. CI: typecheck (özellikle `fulfillment-run.ts` `duePackages` dönüş tipi, `fulfillment-push.ts` compensation'da `updateMarketplacePackages({...saved})`, `listing-settings` route'unda `req.validatedBody.fulfillment_mode`), lint, entegrasyon. `gh pr checks --watch` / `bekle-dal.sh`.
3. Panel (yapılmadı): `apps/panel/src/features/marketplaces/components/listing-settings-card.tsx` + `listing-settings.ts` + `listings-api.ts`'e `fulfillment_mode` seçimi (GET yanıtındaki `fulfillment_modes` dışındakiler kapalı/disabled); sipariş detayına `GET /admin/orders/:id/marketplace-packages` ile "Pazaryeri paketi" satırı (durum, kargo firması, takip no, bekleyen adım, hata, "Hazırlamaya başla" ve "Fatura numarası" formu; Vazgeç kırmızı); `ship-dialog.tsx`'e `wholeOnly` (pazaryeri siparişinde adet düzenleme kapalı, `order-actions.tsx`). i18n `apps/panel/src/locales/tr.json` + `en.json` (`marketplaces.status.kinds.fulfillment: "paket"` dahil).
4. Belgeler: `docs/entegrasyonlar/pazaryeri.md` §6'ya "T-P7a doğrulamaları" paragrafı (F16 notları: Trendyol status çağrısı yanıtı, update-tracking-number'ın taşıyıcı kodu istememesi, common label gövdesi/ZPL, şubenin çizdiğimiz PDF'i kabulü, `package_write` oran grubu); `progress/oguzhan.md` oturum notu.
5. PR aç (gövde Türkçe; Context7 bu ajanda yoktu: olay adları depo kullanımından doğrulandı — `tenant-webhooks-queue.ts`, `einvoice-queue.ts`; belge T-P7c için `security-reviewer` zorunlu diyor → birleştirmeden önce çalıştırılmalı, PR'a not). Birleştirme yapılmaz.

## İlgili dosyalar
apps/backend/src/lib/marketplaces/{fulfillment.ts,adapter.ts,listing-settings.ts,registry.ts,subscriber-policy.ts,trendyol/fulfillment.ts}
apps/backend/src/workflows/marketplace/fulfillment-{queue,push,label,run,events}.ts, steps/whole-package.ts
apps/backend/src/api/admin/orders/[id]/marketplace-packages/**, api/http/marketplace-package-routes.ts
apps/backend/src/jobs/marketplace-fulfillment-push.ts, subscribers/marketplace-fulfillment.ts
packages/testing/src/trendyol/{packages.ts,orders.ts,fake-server.ts}
apps/backend/integration-tests/http/trendyol-fulfillment.spec.ts

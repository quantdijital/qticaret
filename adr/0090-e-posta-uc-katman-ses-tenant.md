# ADR-0090: E-posta: üç katman (işlem, pazarlama, kurumsal), SES tenant ve üst panel rölesi, kontör, posta kutusu sağlayıcı soyutlaması

- **Durum:** Önerildi (Oğuzhan, 2026-11-30)
- **Tarih:** 2026-11-30
- **İlgili:** docs/27 (plan, PR dilimleri, maliyet, kaynaklar); adr/0036 (bildirim altyapısı, `deliver()`, SMTP eki), adr/0038 (İYS, tek tıkla çıkış), adr/0050 (toplu kampanya, otomatik durdurma), adr/0066 (biçim sözleşmesi), adr/0085 (kredi defteri, imzalı istek), adr/0089 (dil başına kardeş satır)
- **Dayanak:** sahip (2026-11-30): işlem, pazarlama ve kurumsal e-posta bizim panelimizden; SES üst panele bağlanıp mağazalara dağıtılsın; her pakete hak, fazlası ek ücret; kurumsal e-postada da aynı satış taktiği; altyapı yıllık ~20.000 TL'lik üründe pahalı olmasın; şirket henüz yok. Kararları bize bıraktı.

## Bağlam

- Gönderim tek yoldan (`workflows/messaging/deliver.ts`) geçer; taşıyıcılar Resend (canlı), Mailpit (geliştirme), mağazanın kendi SMTP'si. Kendi SMTP sunucumuz yok.
- Gönderen alan adı Resend'de; adr/0036 güvenlik eki "her mağazaya ayrı Resend hesabı" diyor, ama bunu kuran otomasyon yok; tek hesapta itibar ortak.
- Şablonlar TS fonksiyonu; yalnız metinler düzenlenebilir. Kampanya var (adr/0050), sürükle-bırak tasarımcı kapsam dışıydı.
- Kota günlük sabit (5.000); e-posta kredisi yok. Kredi defteri yalnız yapay zekâda (adr/0085, üst panel).
- Kurumsal e-posta (yönlendirme, kutu) yok.

## Karar

1. **Üç ürün katmanı ve ortak gönderim altyapısı:** işlem e-postaları, pazarlama, kurumsal e-posta; altta gönderim altyapısı (docs/27 dört katman olarak anlatır, §3–§6).
2. **Gönderim: Amazon SES tenant, `eu-central-1`, tek AWS hesabı bizde.** Üst panel her mağaza için tenant + alan adı kimliği (Easy DKIM, özel MAIL FROM) kurar. İki ortak configuration set (`transactional`, `marketing`), mağaza kimliği message tag. Pazarlama `news.` alt alan adından. `SuppressionScope=TENANT`.
3. **Röle üst panelde:** doğrula → kota/kredi → kuyruk → gönderici; mağaza imzalı istekle (adr/0085) çağırır, AWS anahtarı mağazaya inmez. Mağaza tarafında outbox + yeniden deneme.
4. **Sağlayıcı soyutlaması:** SES (varsayılan), Resend (yedek ve geçiş), mağazanın SMTP'si (bugünkü ayar). Seçim ayardır.
5. **Koruma:** adr/0050 eşikleri yerinde; SES tenant duraklatma olayları üst panelde dinlenir; yeni mağazada kademeli kota ve kampanyada çift onay.
6. **İşlem e-postası ücretsiz** (adil kullanım 10.000/ay); blok editör gövdeye de açılır; marka ayarları hepsine uygulanır; **bugünkü görünüm varsayılan düzen olarak korunur** (adr/0066 ruhu); dil başına satır (adr/0089).
7. **Pazarlama kredisi:** plan hakkı (giriş 5.000/ay) + ek paket (10.000 = 99 TL); değerler üst panel plan ayarı. adr/0085 defteri `kind` ile genelleşir. Kredi bitince yalnız kampanya durur.
8. **Blok editör kendi panelimizde, MJML ile işlenir;** belge biçimi bizim blok JSON'u. B planı: GrapesJS + mjml ya da EasyEmail gömmek (lisans denetimiyle).
9. **Hazır otomasyonlar aç/kapa ayarıyla** (hoş geldin, terk edilmiş sepet, yorum isteği, geri kazanma, fiyat düşüşü, stok geldi); akış kurucu sonra. Ölçüm toplu; kişi bazlı izleme yalnız izin + ayarla.
10. **Kurumsal e-posta:** her pakette ücretsiz yönlendirme (SES alımı; From yeniden yazma "Ad via Mağaza", Reply-To, DKIM; yalnız o alan adında kutusu olmayan mağaza). **Posta kutusu sağlayıcı soyutlaması:** A (şimdi) kendi Mailcow'umuz, giden SES rölesiyle, sınırlı pilot; B (şirketten sonra) Titan ya da OpenSRS bayiliği, isteğe bağlı Google Workspace. Panel ekranı tek; okuma web postasında ve mobil uygulamada, panel tek tıkla bağlantı verir.
11. **Geliştirme SES sandbox'ta;** canlı erişim şirket kurulunca. O zamana kadar canlıda Resend sürer.

## Alternatifler

| Seçenek | Neden seçilmedi |
|---|---|
| Mağaza başına ayrı Resend hesabı | Elle açılır, üst panelden yönetilemez; maliyet SES'in ~7–10 katı |
| Tek Resend hesabı | İtibar bütün mağazalarda ortak |
| SendGrid subuser, Mailgun subaccount, Postmark, SparkPost, Mailjet bayi | Alt hesap izolasyonu var ama fiyat yüksek (ör. Mailgun ~1.080 $/1M, Postmark 1,5M 775 $; SES 1M ≈ 105 $) |
| Kendi MTA'mız (Postfix vb. giden) | IP ısıtma, kara liste, itibar ve nöbet yükü; küçük ekip kaldırmaz |
| Mağazalar SES'e doğrudan gönderir (`ses:TenantName`, `ses:FromAddress` koşullu IAM) | Mümkün, ama anahtar her kurulumda; kota/kredi gönderimden sonra sayılır; çıkış ve bastırma iki yerde |
| Mailchimp/Klaviyo entegrasyonu | Kişi verisi üçüncü tarafta; İYS ayrı; mağazaya ek ücret (adr/0050) |
| Kutu: yalnız Google Workspace / Microsoft 365 bayiliği | Bayi sözleşmesi şirket ister; marj küçük (Workspace Starter ₺71,20/ay); 365 CSP karmaşık. Premium seçenek olarak B'de kalır |
| Kutu: Titan/OpenSRS hemen | Sözleşme şirket ister; B senaryosu olarak tutulur |
| Kutu: Stalwart, iRedMail, Mailu | Stalwart'ta REST kaldırıldı (JMAP), iRedMail API ücretli, Mailu sınırlı; Mailcow REST API + SOGo + ActiveSync sunar |

## Sonuçlar

- Üst panel gönderimde çalışma anı bağımlılığı olur; outbox kesintide iletiyi saklar, Resend yedeği hesap askısına karşı kalır.
- Üst panelde yeni modüller (tenant kurulumu, röle, gelen posta, kutu sağlayıcısı) ve `ai-credits`'in genelleşmesi: Deniz'in ağırlık merkezi; migration'lar ve `TENANT_API_ROUTES` değişiklikleri PR'larda ona not düşülür.
- `sender-domain-card` kalır, DNS kayıtlarının kaynağı SES olur. Günlük sabit kota plan hakkı + kredi ile yer değiştirir.
- Mailcow (A) bizim işlettiğimiz bir posta sunucusudur: yedek, izleme ve kötüye kullanım sınırları M7'nin kabulüdür.
- KVKK: SES ve B sağlayıcıları yurt dışı aktarım; avukat görüşü ve `docs/kvkk-envanter.md` güncellemesi canlıdan önce.
- Vitrin, SEO ve Türkçe adresler etkilenmez.
- Kod dışı: şirket, AWS canlı erişim başvurusu (metni biz hazırlarız), bayi teklifleri sahibindir.

## Ek (2026-11-30): yönlendirmenin SES tenant'ı (docs/27 M6, güvenlik incelemesi O5)

- Sorun: ücretsiz yönlendirme (M6) mağazanın kendi SES tenant'ından gider. Dışarıdan gelen spam'i sahip "spam" işaretlerse şikâyet mağazanın tenant'ına yazılır; SES tenant'ı duraklatırsa sipariş e-postaları da durur.
- Tercih edilen yol: yönlendirmeler platformun ayrı "forwarding" tenant'ından gider; mağazanın alan adı kimliği bu tenant'a da ilişkilendirilir. Bunun için bir kimliğin birden çok tenant'a bağlanabildiği (`CreateTenantResourceAssociation`) AWS SES v2 belgesinden doğrulanmalı; 2026-11-30 oturumunda doğrulanamadı.
- Uygulanan yol (doğrulanana kadar): `stream=forwarding` etiketli olaylar (yönlendirme ve hedef kod e-postası; `forwarding` configuration set) mağazanın bastırma listesine ve bizim duraklatma kararımıza katılmaz (`lib/email-relay/events.ts`).
- Kalan risk: SES'in kendi tenant itibar ölçümü ve otomatik duraklatması yönlendirme şikâyetlerini mağaza tenant'ında sayabilir; buna karşı yalnız günlük sınır (`CP_EMAIL_FORWARD_DAILY_CAP`), spam/virüs kararı zorunluluğu (fail-closed) ve DMARC reject reddi vardır. Canlıya almadan önce (docs/25) belge doğrulanır; çoklu ilişkilendirme mümkünse ayrı tenant'a geçilir.
- **Güncelleme (2026-11-30, dal `oguzhan/e-posta-takipler`): ayrı tenant'a geçildi.** AWS SES tenants rehberi ve `CreateTenantResourceAssociation` belgesi doğrulandı (bir kaynak birden çok tenant'a bağlanabilir; gönderimde tenant'ın kaynak izni denetlenir). Yönlendirme ve hedef kod e-postaları platformun tek tenant'ından gider (`SES_FORWARDING_TENANT`, varsayılan `qt-forwarding`). Mağazanın alan adı kimliği yönlendirme açıkken bu tenant'a da ilişkilidir; ortak `forwarding` configuration set'i bir kez ilişkilendirilir, mağaza başına kaldırılmaz. Kapatma ve kurulum kaldırmada kimliğin bu ilişkisi önce kaldırılır (kalan ilişki kimliğin silinmesini engeller). Yukarıdaki olay ayrımı (`stream=forwarding` bastırmaya girmez) yerinde kalır. Bedel: yönlendirme tenant'ının bastırma listesi mağazalar arasında ortaktır. Ayrıntı: docs/27 "M6 O5 takip".
- **Güncelleme 2 (2026-11-30, PR #582 güvenlik incelemesi): ortak bastırma listesi kaldırıldı, bastırma mağaza başına bizde.** Ortak liste bir silahtı: A mağazası B'nin sahibinin adresini hedef ekleyip kod e-postasını spam işaretletirse adres ortak listeye girer, B'nin yönlendirmeleri sessizce düşerdi. Yönlendirme tenant'ı artık `SuppressionScope=TENANT`, `SuppressedReasons=[]` ile kurulur; önceden kurulmuşsa `PutTenantSuppressionAttributes` ile aynı hale getirilir. `stream=forwarding` olaylarında kalıcı geri dönme ya da şikâyet yalnız o mağazanın hedefini durdurur (`email_forward_target.stopped_reason`, hedef `pending`'e döner, yeni kodla yeniden onaylanır; panelde "Durduruldu"). Tek mağazanın ortak tenant itibarını düşürmemesi için şikâyetler ve kalıcı geri dönmeler mağaza başına günlük sayılır; 3 şikâyet ya da 10 geri dönmede o mağazanın yönlendirmesi kendiliğinden kapanır (`email_forwarding.auto_off_reason`), kimlik tenant'tan ayrılır, denetim satırı ve hata logu düşer; sahip yeniden açabilir. Ek önlemler: ham gönderim `FromEmailAddress` taşır ve yeniden yazılmış From alan adı mağazanınkiyle aynı değilse gönderilmez; kimliğin bağlandığı tenant adı ayar satırında tutulur (`ses_tenant_name`), kapatma ve kurulum kaldırma o adı kullanır. Ayrıntı: docs/27 "PR #582 güvenlik incelemesi".

# ADR-0093: Yapay zekâ sohbet sayfası: mağaza verisini okuyan araçlar, yapılı bloklar, kayıtlı konuşmalar

- **Durum:** Önerildi (otonom, 2026-12-02; sahip isteği aynı gün, gözden geçir)
- **Tarih:** 2026-12-02
- **İlgili:** adr/0079 (panel yardımcısı; bu ADR onun ikinci aşamasıdır: Y2 "okuma" araçları ve açık soru 4 "geçmişli sohbet"), adr/0071 (yapay zekâ çekirdeği: servis seçimi, kapı, tavanlar, kullanım satırı), adr/0085 (platform kredisi), adr/0040 (personel rolleri), adr/0011 (denetim kaydı), adr/0041 (KVKK), adr/0039 (raporlar).
- **Dayanak:** sahip (2026-12-02): sol menüden girilen, tam sayfa sohbet; geçmiş konuşmalar kayıtlı; mağazanın kendi verisine ayrıntılı soru, ayrıntılı cevap; rapor sorularında grafik eğilimi ama her cevapta grafik değil.

## Bağlam

Sağdaki yardımcı (adr/0079 Y1) yalnız ekran bulur: iki `navigate` aracı, 1.000 token, düz metin, konuşma Redis'te en çok 24 saat. Kullanışlılık araştırması (2026-12-02) en büyük eksiği "mağaza verisini okuyamıyor, cevabı kısa ve düz, geçmişi yok" diye saptadı. Rakipler (Shopify Sidekick, ikas Asistan) veriyi okuyup grafikle cevap veriyor.

## Karar

1. **Aynı bayrak, aynı tavan.** Sohbet sayfası `ai.assistant` bayrağının arkasındadır; her model çağrısı 1 işlemdir ve günlük `assistant` grubundan (mağaza ve kişi tavanı) düşer. Kullanım satırında iş adı `assistant` kalır (platform kredisi ağ geçidi işi bu adla tanır); turun araçları adlarıyla ve sayılarıyla son satıra yazılır, metin yazılmaz.
2. **Okuma araçları kapalı bir listedir.** Her araç var olan bir rapor okuyucusunu çağırır (yeni sorgu dili, SQL ya da serbest adres yok): satış, müşteri, finans, stok ve arama raporları, bekleyen işler, katalog sağlığı, stok listesi, son siparişler. Aracın rol kuralı, karşılığı olan panel ucunun kuralıdır (`lib/staff/permissions.ts` `decide(role, "GET", <uç>)`): kişi panelde göremediği raporu sohbetten de alamaz. Yazan araç yoktur.
3. **Sayıyı model yazmaz, sunucu gösterir.** Okuma aracı sonucu sunucuda tur boyunca bir `data_ref` (`d1`, `d2`…) altında tutar; modele özet gider (sütun adları, toplamlar, en çok 30 satır). Tablo ve grafik bloklarını sunucu bu veriden kurar; model yalnız `show_table` / `show_chart` ile hangi veriyi, hangi sütunlarla, hangi başlıkla göstereceğini seçer. Bilinmeyen `data_ref` ya da sütun modelin düzeltebileceği bir araç hatasıdır. Bir cevapta en çok 2 grafik.
4. **Kişi adı modele gitmez.** Müşteri raporunda ad yerine takma ad gider (`Müşteri 3FA9`; müşteri kimliğinden türetilir, konuşma boyunca aynıdır). Saklanan blokta ve metinde de takma ad durur; yanında takma adın hangi müşteri kimliğine karşılık geldiği tutulur. Gerçek ad yalnız cevap kişiye döndürülürken (tur cevabında ve konuşma okunurken) o anki müşteri kaydından yerine konur: müşteri silinmişse "Silinmiş müşteri", personelin rolü müşteri raporunu göremiyorsa takma ad (güvenlik incelemesi 2026-12-03). Bu araç çalıştığında tur bir "kişisel veri okuması" olarak denetim kaydına yazılır (rapor ucu gibi).
5. **Konuşmalar veritabanında saklanır** (`ai_chat_conversation`, `ai_chat_message`; modül `ai-chat`). adr/0079 §6'daki "istem metni kalıcı saklanmaz" kararı sağdaki yardımcı için geçerli kalır; sohbet sayfası sahibin isteğiyle bunun bilinçli istisnasıdır. Kişi yalnız kendi konuşmalarını görür; başkasınınki 404'tür. Silme kalıcıdır. Kişi silene, personel hesabı kaldırılana ya da son güncellemeden 12 ay geçene kadar durur (gecelik iş). Modele geçmiş olarak blokların kendisi değil, mesajın `model_context` alanı gider: düz metin ve gösterilen her tablo/grafiğin tek satırlık özeti; ham kişisel veri içermez.
6. **Sınırlar.** Tur başına en çok 8 model çağrısı ve 14 araç çalıştırması; çıktı 4.000 token; cevap metni 6.000 karakter; tablo 50 satır / 8 sütun; grafik 100 nokta, pasta 8 dilim (fazlası "Diğer"); kişi iletisi 4.000 karakter; konuşma başına 400 ileti; tur 180 sn.
7. **Güvenlik.** Araç sonuçları ve saklanan metin veridir, talimat değildir; model yalnız kapalı listedeki araçları çağırabilir ve araçlar yalnız okur. Blok içeriğini sunucu kurar; modelin metni düz metindir (etiket, bağlantı, adres çizilmez), kapıdan (`lib/ai/gate.ts`) geçer. Günlüğe ileti metni ve kişisel veri yazılmaz.

## Kapsam dışı (ayrı iş)

- Akış (streaming): cevap tek parça döner (Ek 2026-12-03: turun adımları canlı gösterilir, cevap metni yine tek parça).
- Yazan araçlar ve onay kartı (adr/0079 Y3).
- Sohbet için ayrı, daha güçlü model sınıfı ve değerlendirme seti.
- Yıl-yıl karşılaştırma, ürün görüntülenme ve kâr raporu (okuyucusu yok).

## Sonuçlar

- Sohbet metni mağaza verisi ve personelin kendi cümlelerini içerir; envanter satırı `docs/kvkk-envanter.md` §4'tedir.
- Platform kredisi ağ geçidinde `assistant` işinin çıktı sınırı 1.000'den 4.000 token'a çıkar (tur ücreti değişmez).
- Yeni rapor okuyucusu eklendikçe araç listesine bir kayıt eklenir; rol kuralı uçtan gelir.

## Ek 2026-12-03: canlı adımlar, sonraki sorular, cevap biçimi

Sahip isteği (2026-12-03): sayfa bir dakikayı aşan turlarda yalnız "Düşünüyor…" gösteriyordu; cevaptan sonra sorulabilecek soruları önermesi istendi.

1. **Akışlı tur.** `POST /admin/ai/chat/turns/stream` aynı gövdeyi alır ve `/turns` ile aynı korumaların arkasındadır (bayrak, yalnız kişi, `ai_assistant` hız sınırı, gövde doğrulaması: tek ortak ara katman listesi; rol kuralı ve plan kapısı da aynı). Cevap `text/event-stream`'dir: `step` `{ kind: "thinking" | "tool", tool?, label, done? }` model çağrılırken ve bir araç başlarken; `done` `/turns`'ün döndürdüğü JSON'un aynısı; `error` `/turns`'ün hata gövdesi ve `http_status` (panel aynı biçimde okur). 15 saniyede bir yorum satırı (`: keep-alive`) aradaki vekil bağlantıyı ölü saymasın diye; `Cache-Control: no-store`, `X-Accel-Buffering: no`; CORS değişmez. Eski `/turns` aynen kalır; panel akış isteği hiç olay gelmeden düşerse onu çağırır.
2. **Adımların taşınması.** Medusa adımı yanıta yazamaz; rota sunucuda rastgele bir kimlik (UUID; istemciden alınmaz) üretir, bu süreçte bir dinleyiciyi o kimlikle kaydeder ve workflow girdisinde yalnız kimliği verir. Döngü (`runAssistantLoop` `onProgress`) model çağrısında ve listedeki bir araç başlarken haber verir; olay yalnız aracın kimliğini taşır. Etiketi rota kapalı bir haritadan kurar ("Satış raporu okunuyor…", "Grafik hazırlanıyor…"; tr/en); haritada olmayan ad yansıtılmaz, genel "Veri okunuyor…" gider. Kişinin sözleri, modelin metni ve araç argümanları olaya, `workflow_execution`'a ve loga girmez; kalıcılık ve Redis yok. Dinleyici istek bitince (başarı, hata, kopma) `finally` içinde silinir; başka süreçte koşan adımın olayı düşer, tur yine `done` ile biter.
3. **Cevap metni parça parça akmaz.** Metin kişiye ancak bütün olarak kapıdan (`lib/ai/gate.ts`, adr/0079 §4; bu ADR §7) geçtikten sonra gösterilir: kapı reddederse cevabın yerine sabit cümle konur ve bloklar gösterilmez; parça parça akan metin reddedilecek bir cevabın bir kısmını çoktan göstermiş olurdu. Bu yüzden akış yalnız adımları taşır, cevap `done` ile tek parça gelir.
4. **Kopma.** Kişi sayfadan ayrılırsa ya da bağlantı koparsa tur durdurulmaz: biter, saklanır ve ücretlendirilir (düz `/turns` gibi); kişi konuşmayı yeniden açınca cevabı görür. Panel 90 saniye hiç olay gelmezse (her olayda sayaç yeniden başlar) ya da toplam 180 saniyede bekleyişi bırakır.
5. **Sonraki sorular.** Model cevabın sonunda `suggest_followups({ questions: 1–3 })` sunum aracını çağırabilir (sistem talimatı: yalnız doğal bir sonraki soru varsa, kişinin dilinde, okuyabildiği mağaza verisi hakkında). Her soru tek satır, en çok 80 karakter, temizlikten değişmeden geçmeli (etiket, adres, iletişim deseni, işaret yok), ortak kapıdan geçmeli ve turun müşteri takma adını içermemeli; geçmeyen sessizce düşer, en çok üç tutulur. Araç kapanış aracıdır: cevap metniyle aynı yanıtta çağrılırsa tur orada biter, sonucuna ek model çağrısı harcanmaz; tablo ya da grafik sayılmaz. Sorular `message.suggestions` olarak döner ve iletiyle saklanır (`ai_chat_message.suggestions`, boş olabilir jsonb); panel yalnız son cevabın altında düğme olarak gösterir, tıklanınca kişinin iletisi olarak gönderir. Kapının reddettiği cevap soru önermez.
6. **Cevap biçimi.** Sistem talimatına: önce bir iki cümlede doğrudan cevap, sonra kanıt (tablo/grafik), en çok bir kısa çıkarım ya da çekince; dönem ve para birimi her zaman; araç önceki dönemi veriyorsa karşılaştırma; dolgu yok. Model yalnız tablo/grafik gösterip metin yazmazsa sunucu özet uydurmaz: blokların üstüne sabit "Sonuçlar aşağıda." konur; model çağrı sınırına blok göstermiş olarak ulaşırsa tur hata değil, o bloklarla aynı cümleyle cevaplanır.

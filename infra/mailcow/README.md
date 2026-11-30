# Mailcow: kurumsal posta kutuları (docs/27 M7, senaryo A)

Mağazaların kendi alan adındaki posta kutuları (`ahmet@magaza.com`) bizim
Mailcow'umuzda durur. Üst panel Mailcow'u yalnız REST API'siyle yönetir
(`apps/control-plane/src/lib/mailbox/mailcow.ts`); mağaza Mailcow'a hiç
bağlanmaz, anahtarı hiç görmez. Bu belge VDS'in kurulumu ve işletimidir;
uygulama tarafı docs/27 "M7 durumu"nda.

> Durum: **pilot öncesi taslak.** Aşağıdaki değerler önerilen başlangıçtır;
> pilotta (ilk ~10 mağaza) ölçülüp güncellenir (docs/27 §10, VDS kapasitesi).

## 1. Sunucu

- Türkiye'de bir VDS (KVKK: posta Türkiye'de kalır, docs/27 §6.2). Başlangıç:
  4 vCPU, 8 GB RAM (ClamAV açıkken Mailcow'un önerdiği en az bellek; 6 GB
  altına inmeyin), 200 GB SSD + ayrı veri diski. Kapasite tahmini ~300–1000
  kutu (doğrulanmadı).
- Ubuntu LTS, Docker Engine + Compose eklentisi, saat eşitleme (chrony).
- Ters DNS (PTR): sunucunun IP'si `mail.<platform-alan-adı>` adını göstermeli;
  ana makine adı (`MAILCOW_HOSTNAME`) aynısı.
- Güvenlik duvarı: 25, 465, 587, 143, 993, 110, 995, 4190, 80, 443 açık;
  yönetim (SSH) yalnız VPN/bastion'dan.

## 2. Mailcow sürümü

- `mailcow-dockerized` deposu, **etiketli bir sürüm** (`git checkout <etiket>`);
  `master` ya da `nightly` kullanılmaz. Kullanılan etiket bu dosyada,
  aşağıdaki tabloda tutulur.
- Üst panelin istemcisi `data/web/api/openapi.yaml` ile yazıldı (yazma
  istekleri 200 + ileti dizisi döner, hata `danger` türüyle). Sürüm
  yükseltmeden önce o dosyanın farkına bakılır; `add/domain`, `add/mailbox`,
  `edit/mailbox`, `edit/rl-mbox`, `delete/*`, `get/mailbox` değiştiyse önce
  `lib/mailbox/__tests__/provider-contract.unit.spec.ts` güncellenir.
- Güncelleme `./update.sh` ile, bakım penceresinde, yedekten hemen sonra.

| Tarih | Etiket | Not |
| --- | --- | --- |
| (kurulumda doldurulur) | | |

## 3. API anahtarı ve üst panel ayarı

- Mailcow yönetim arayüzü > Sistem > Yapılandırma > Erişim > **API**:
  okuma-yazma anahtarı, **yalnız üst panelin çıkış IP'sine** izinli.
- Üst panelin ortamı (`apps/control-plane/env.example`):
  - `CP_MAILBOX_PROVIDER=mailcow`
  - `MAILCOW_URL=https://mail.<platform-alan-adı>` (yol yok)
  - `MAILCOW_API_KEY` (gizli kasada; koda, loga, bilete yazılmaz)
  - `MAILCOW_MX_HOST` (mağazaların MX'i; boşsa `MAILCOW_URL`'nin ana makinesi)
  - `MAILCOW_WEBMAIL_URL` (SOGo, ör. `https://mail.<platform-alan-adı>/SOGo/`)
  - `CP_MAILBOX_QUOTA_MB` (5120), `CP_MAILBOX_SENDS_PER_HOUR` (100),
    `CP_MAILBOX_EXTRA_PRICE` (kuruş, 2500)
- Mailcow yönetici hesabı: yalnız altyapı sorumlusu, iki adımlı doğrulama
  açık. Personel kutu içeriğini okumaz (docs/kvkk-envanter.md §5).

## 4. Giden posta: SES relayhost

Giden posta doğrudan 25'ten değil, Amazon SES'ten çıkar (IP itibarı ve
docs/27 §3 tek kanal):

- SES'te mağazanın alan adı M1'de zaten doğrulanmış gönderen alan adıdır
  (kutu yalnız doğrulanmış alan adında açılır).
- Sunucu geneli relayhost (bütün alan adları; üst panelin `add/domain`
  çağrısı alan adına ayrı taşıyıcı bağlamaz): `data/conf/postfix/extra.cf`
  içinde `relayhost = [email-smtp.eu-central-1.amazonaws.com]:587`,
  `smtp_sasl_auth_enable = yes`, `smtp_tls_security_level = encrypt` ve
  SES SMTP kullanıcı adı/şifresi (IAM'den, yalnız `ses:SendRawEmail`)
  `sasl_passwd` haritasında (`chmod 600`, depoya girmez). Sonra
  `docker compose restart postfix-mailcow`.
- Sonradan alan adı başına taşıyıcı gerekirse (ör. bir mağaza kendi SES'iyle)
  Mailcow > Yapılandırma > Yönlendirme > Sender-dependent transports; bu
  bugün üst panelde yok.
- SES yapılandırma kümesi: kutu postası için ayrı bir küme (`qt-mailboxes`);
  geri dönme ve şikâyet olayları SNS'le izlenir (§7).

## 5. Giden filtre (rspamd) ve gönderim sınırı

Ele geçirilen bir kutu spam atmasın:

- rspamd **giden** taraması açık (Mailcow'da varsayılan): `reject` eşiği
  15, `add header` 6. Giden spam puanı yüksek ileti reddedilir ve
  rspamd geçmişinde görünür.
- Kutu başına saatlik gönderim sınırı üst panel tarafından her kutuya
  konur (`edit/rl-mbox`, `CP_MAILBOX_SENDS_PER_HOUR`, varsayılan 100/saat);
  sınır konamazsa kutu geri silinir. Alan adının kendi saatlik sınırı da
  alan adı eklenirken konur (kutu sınırının 10 katı, `add/domain`
  `rl_value`).
- Sınırı sık aşan ya da rspamd'nin reddettiği kutu (§7 uyarısı) üst panelde
  Mailcow yönetiminden devre dışı bırakılır (giriş ve gönderim durur, gelen
  posta kabul edilir; sağlayıcı arayüzünde `setActive(false)`, ama üst
  panelde personel düğmesi henüz yok), mağaza sahibine haber verilir, sahip
  panelden şifreyi sıfırlar.
- ClamAV açık; ek boyutu en çok 25 MB.

## 6. Yedek: başka bölgeye günlük, şifreli

- Mailcow'un kendi yedek betiği (`helper-scripts/backup_and_restore.sh
  backup all`) her gece 03:00'te, yerel diske.
- Çıktı **restic** ile, Türkiye'de başka bir veri merkezindeki nesne
  deposuna şifreli gönderilir (restic deposunun parolası gizli kasada;
  sunucuda yalnız okunabilir dosyada, `chmod 600`).
- Saklama: 14 günlük, 8 haftalık (`restic forget --keep-daily 14
  --keep-weekly 8 --prune`). Silinen kutu en geç bu sürede yedeklerden
  düşer (docs/kvkk-envanter.md §5).
- Ayda bir geri yükleme denemesi: ayrı bir makinede tek kutu geri yüklenir,
  sonucu bu dosyanın sonundaki tabloya yazılır.
- Yedek başarısızsa (§7) aynı gün elle alınır.

## 7. İzleme ve uyarı

- Ayakta mı: dışarıdan her 5 dakikada SMTP (25, 587), IMAPS (993) ve
  `https://mail.../SOGo/` denetimi; iki ardışık hata uyarı verir.
- Mailcow'un **watchdog** konteyneri açık; bildirim adresi altyapı
  sorumlusu (`WATCHDOG_NOTIFY_EMAIL`).
- Disk: veri diski %80'i geçince uyarı; kutu kotaları toplamı disk
  boyutunu aşmamalı (kota × kutu ≤ disk × 0,8).
- Kuyruk: Postfix kuyruğunda 15 dakikadan eski 100'den fazla ileti uyarı.
- Kara liste: sunucu IP'si haftada bir Spamhaus ve benzerlerinde denetlenir
  (giden SES'ten çıksa da gelen posta ve geri dönmeler bu IP'den).
- SES: kutu postasının yapılandırma kümesinde geri dönme %5, şikâyet %0,1
  üstü uyarı.
- Yedek işinin çıkış kodu ve restic `check` sonucu günlük raporlanır.

## 8. Mağaza ayrılınca

Üst panelin kalıcı silme/kurulum kaldırma akışındaki `remove_mailboxes`
adımı alan adını ve bütün kutuları Mailcow'dan siler. Adım silemezse uyarı
`provisioning.mailboxes_kept` verir; altyapı sorumlusu kutuları elle siler
ve tabloya yazar.

## Geri yükleme denemeleri

| Tarih | Yedek | Sonuç | Yapan |
| --- | --- | --- | --- |
| (pilotta doldurulur) | | | |

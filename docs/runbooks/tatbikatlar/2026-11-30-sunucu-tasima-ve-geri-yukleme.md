# Prova 2026-11-30: geri yükleme ve sunucu taşıma (canlı yığın, geçici kapsayıcılar)

Ortam: `infra/docker/compose.prod.yml` geçici adlarla (`QT_PREFIX=qt-f16in`), canlı backend imajı, tek mağaza (`qt_tenant_s100001`), anahtarlar yalnız bu prova için üretildi ve silindi.

## Mantıksal yedek → yok et → yeni Postgres'e geri yükle

| Adım | Sonuç |
| --- | --- |
| Mağaza: migration (doğrudan) + 25.000 satırlık prova tablosu; 329 tablo, 32 MB | migration 13,7 sn |
| `backup.sh`, üst panel kapsayıcısından, `qt_provisioner` ile, age'e şifreli | 0,4 sn, 1,1 MB |
| Yedek sunucu dışına kopyalandı; yığın `down -v` (bütün birimler silindi) | 0 birim kaldı |
| Boş yığın açıldı (Postgres, PgBouncer, Redis, SeaweedFS, üst panel + migration) | 27,6 sn |
| Rol + veritabanı provisioner'ın SQL'iyle (aynı şifre), `restore.sh --role qt_tenant_s100001 --strict` | 3,9 sn; **329/329 tablo eşleşti**, 25.000 satır; mağaza rolüne ait olmayan tablo 0 |
| Mağaza PgBouncer'dan açıldı | `/health` 200, 4,6 sn |
| Ret denemeleri | yanlış anahtar, dolu veritabanı, olmayan rol veritabanı, değiştirilmiş döküm (sha256): dördü de reddedildi |

**Bulunan ve düzeltilen:**
1. Üst panel imajının `pg_dump`'ı 17'ydi (Debian 13); dökümü `SET transaction_timeout` taşıyor, 16 sunucu geri yüklemede reddetti. İmaj artık sunucunun ana sürümündeki istemciyi PostgreSQL deposundan alıyor (`PG_MAJOR=16`).
2. SeaweedFS bucket'ı yoktu; platform anahtarı yalnız kendi bucket'ının yöneticisi olduğu için ilk yükleme `AccessDenied`. Bucket artık açılışta yaratılıyor.
3. `restore.sh` yönetici girişiyle geri yüklüyordu (dökümdeki kod yönetici yetkisiyle çalışabilirdi). `--role` eklendi.

## Birim arşiviyle taşıma

| Adım | Sonuç |
| --- | --- |
| Mağaza ve yığın durduruldu, 5 birim `tar.gz` | 13 sn (Postgres 15 MB, üst panel durumu 2,9 MB) |
| `down -v`, birimler arşivden açıldı, `up -d --wait` | 32 sn |
| Mağaza kapsayıcısı yeniden kuruldu | `/health` 4 sn; nginx üzerinden 200; 25.000 satır ve 12 yedek dosyası yerinde |

Not: mağaza kapsayıcıları taşınmaz; eski ağ kimliğine bağlı kalırlar. Yeni sunucuda üst panelden başlatılır (runbook adım 5).

## Zamanlanmış yedek

`scheduled-backup.sh`: mağaza + `qticaret_cp` yedeklendi; budama denemesi (sahte eski yedekler): 15 günlük olmayan ve ayın ilki olmayan iki yedek silindi, ayın ilkleri ve son 35 gün kaldı; ikinci kopya kancası birimin yolunu aldı.

## Denenemeyenler

İki gerçek sunucu arasındaki aktarım hızı, DNS çevirme, gerçek çevrimdışı anahtarla açma, üst panelin `tenant.js start` komutuyla mağazayı yeniden kurması (provisioner başka PR'da).

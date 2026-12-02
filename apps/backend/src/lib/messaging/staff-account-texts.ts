/**
 * What a staff member's own account messages say (the owner, 2026-11-06):
 * a new login address to confirm, and the notices that their password or
 * address changed. Part of the message catalog (`texts.ts`).
 */
export const STAFF_ACCOUNT_TEXTS: Readonly<Record<string, string>> = {
  "footer.staff_account":
    "Bu e-posta, {{shop}} yönetim panelindeki hesabınızın güvenliği için gönderildi.",
  "staff_email_confirm.subject": "{{shop}} panelinde yeni e-posta adresinizi onaylayın",
  "staff_email_confirm.preheader": "Onaylayınca panele bu adresle giriş yaparsınız.",
  "staff_email_confirm.heading": "Yeni e-posta adresinizi onaylayın",
  "staff_email_confirm.intro":
    "{{shop}} yönetim panelindeki hesabınızın giriş adresini bu adres olarak değiştirmek istediniz. Onaylayana kadar eski adresiniz geçerli kalır; bağlantı 24 saat geçerlidir ve bir kez kullanılır.",
  "staff_email_confirm.button": "Adresimi onayla",
  "staff_email_confirm.ignore":
    "Bu isteği siz yapmadıysanız e-postayı yok sayın; hiçbir şey değişmez.",
  "staff_account.heading": "Hesabınızın giriş bilgisi değişti",
  "staff_account.subject.password": "{{shop}} panelinde şifreniz değiştirildi",
  "staff_account.intro.password":
    "{{shop}} yönetim panelindeki hesabınızın şifresi değiştirildi. Diğer cihazlardaki açık oturumlarınız kapatıldı.",
  "staff_account.subject.email_requested": "{{shop}} panelinde e-posta adresi değişikliği istendi",
  "staff_account.intro.email_requested":
    "{{shop}} yönetim panelindeki hesabınızın giriş adresinin {{address}} olarak değiştirilmesi istendi. Yeni adres onaylanana kadar bu adres geçerli kalır.",
  "staff_account.subject.email_changed": "{{shop}} panelinde e-posta adresiniz değişti",
  "staff_account.intro.email_changed":
    "{{shop}} yönetim panelindeki hesabınızın giriş adresi {{address}} olarak değiştirildi. Panele artık bu adresle giriş yapılır.",
  "staff_account.not_you":
    "Bunu siz yapmadıysanız hemen şifrenizi yenileyin ve mağaza sahibine haber verin.",
  "staff_sign_in_locked.subject": "{{shop}} panelinde hesabınıza giriş deneniyor",
  "staff_sign_in_locked.preheader":
    "Çok fazla hatalı deneme nedeniyle giriş {{minutes}} dakika durduruldu.",
  "staff_sign_in_locked.heading": "Hesabınıza giriş deneniyor",
  "staff_sign_in_locked.intro":
    "{{shop}} yönetim panelindeki hesabınıza {{at}} itibarıyla çok sayıda hatalı şifreyle giriş denendi. Bu yüzden hesabınıza giriş {{minutes}} dakika durduruldu; süre dolunca yeniden giriş yapabilirsiniz. Açık oturumlarınız etkilenmez.",
  "staff_sign_in_locked.if_you": "Bu denemeleri siz yaptıysanız bir şey yapmanız gerekmez.",
  "staff_sign_in_locked.not_you":
    "Siz yapmadıysanız şifrenizi yenileyin ve iki adımlı doğrulamanın açık olduğunu kontrol edin. Gerekirse mağaza sahibine haber verin.",
}

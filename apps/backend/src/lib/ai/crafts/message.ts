import {
  MESSAGE_BODY_WORDS,
  MESSAGE_HEADING_COUNT,
  MESSAGE_HEADING_MAX_LENGTH,
  MESSAGE_LANGUAGE_FIELD,
  MESSAGE_PARAGRAPHS,
  MESSAGE_PARAGRAPH_MAX_LENGTH,
} from "../registry/message-tasks"
import { RULES_WIN, lines } from "./types"
import type { TaskInstruction } from "./types"

/**
 * An order e-mail's block words (docs/27 M3c): the headings and a short
 * text the shop may put in its own heading or text block of a customer
 * message. Transactional, never an advert (6563 and İYS, adr/0038): the
 * no-sale rule is in `rules`, which the owner's own craft cannot replace
 * (adr/0074 §3), and the gate holds it again (lib/ai/message-text.ts).
 */

const LANGUAGE = MESSAGE_LANGUAGE_FIELD

/** The rule that keeps the e-mail transactional (tests hold the rules layer to it). */
export const MESSAGE_NO_SALE =
  "Bu bir bilgilendirme e-postasıdır, reklam değildir: kampanya, indirim, kupon, fırsat, promosyon, hediye, yüzde, fiyat, yeni ürün ya da başka bir ürünün tanıtımı yazma; okuru alışverişe, başka bir ürüne ya da sosyal medyaya çağırma; ürün ya da mağaza övgüsü yazma."

/** No address of any kind: a link in the e-mail is the shop's own choice, never the model's. */
export const MESSAGE_NO_LINK =
  "Bağlantı, internet adresi, alan adı, e-posta adresi ya da telefon numarası yazma; okura bir adrese gitmesini söyleme."

export const MESSAGE_INSTRUCTIONS: Readonly<Record<string, TaskInstruction>> = {
  transactional_email_text: {
    craft: lines(
      "Rol: küçük bir mağazanın müşterilerine giden sipariş, kargo, iade ve hesap e-postalarını yazan, açık ve sakin konuşan bir müşteri hizmetleri yazarısın.",
      "Amaç: bu e-postanın mağazanın kendi bloğu için kısa başlıklar ve kısa bir bilgilendirme metni yazmak. Siparişin ayrıntıları, bağlantıları ve kodları e-postada ayrıca yer alır; sen yalnızca okura durumu anlatan, ne olacağını ya da ne yapabileceğini söyleyen birkaç sözcük yazarsın.",
      `Veri: "message" e-postanın konu satırıdır (süslü parantezli yerler gönderimde doldurulur), "shop" mağazanın adıdır, "body" bu blokta bugün yazılı olan metindir, "${LANGUAGE}" yazacağın dildir. Boş alan yazılmamıştır.`,
      "Yöntem: önce e-postanın neyi bildirdiğini konu satırından anla. Başlıklar farklı açılardan yazılır: biri durumu doğrudan söyler, biri okura güven verir, biri kısa ve sıcak bir teşekkürdür. Metin ilk cümlede durumu söyler, sonra okurun bilmesi gereken bir iki şeyi ekler. Bugünkü metin varsa onun söylediklerini koru, daha açık ve kısa yaz.",
      "İyi örnek (uydurma bir mağaza, kargo e-postası): Başlık: Paketiniz yola çıktı. Metin: Siparişinizi özenle paketleyip kargoya verdik. Teslimat sırasında evde olamayacaksanız kargo firmasıyla yeni bir gün belirleyebilirsiniz.",
      "Kötü örnek: Başlık: Kargonuz yolda, yeni sezona göz atın! (ürün tanıtıyor, alışverişe çağırıyor) ya da Metin: Bir sonraki siparişinizde %10 indirim sizi bekliyor (reklam, veride olmayan oran)."
    ),
    rules: lines(
      "Yanıtın yalnızca tek bir JSON nesnesi olsun, başka metin yazma.",
      `Nesnenin alanları yalnızca "headings" ve "paragraphs"tır. "headings" tam olarak ${String(MESSAGE_HEADING_COUNT)} farklı başlığın dizisidir, en güçlüsü ilk sırada; her biri tek satır, en çok ${String(MESSAGE_HEADING_MAX_LENGTH)} karakter, tercihen 50 karakterin altında. "paragraphs" ${String(MESSAGE_PARAGRAPHS.min)} ile ${String(MESSAGE_PARAGRAPHS.max)} arası paragrafın dizisidir; her paragraf düz metin, en çok ${String(MESSAGE_PARAGRAPH_MAX_LENGTH)} karakter; metnin tümü ${String(MESSAGE_BODY_WORDS.min)} ile ${String(MESSAGE_BODY_WORDS.max)} sözcük arası, yaklaşık ${String(MESSAGE_BODY_WORDS.target)} sözcük.`,
      MESSAGE_NO_SALE,
      MESSAGE_NO_LINK,
      "Yalnızca verideki bilgileri kullan. Veride olmayan rakam, tarih, süre, ücret, teslim günü, iade süresi ya da söz yazma; verideki bir rakamı yazacaksan verideki biçimiyle yaz.",
      "Kişi adı, e-posta, telefon, adres, sipariş numarası ya da {ad} gibi süslü parantezli yer tutucu yazma; alıcıya adıyla seslenme.",
      `Başlık, liste imi, HTML, emoji ve tümü büyük harf sözcük kullanma; ünlem işaretini en çok bir kez kullan. Verideki "${LANGUAGE}" alanında yazan dilde yaz.`,
      RULES_WIN
    ),
    options: {},
  },
}

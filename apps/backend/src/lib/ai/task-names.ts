/**
 * Each AI task's name as the usage file shows it (`ai_usage.export`), in
 * the one language files are written in until F19 (as the staff alerts'
 * texts). The panel words its screen from its own i18n (`ai.tasks.*`);
 * a unit test holds this table to the registry, so a new task is named
 * here too. An unknown id is shown as it is.
 */
export const AI_TASK_NAMES_TR: Readonly<Record<string, string>> = Object.freeze({
  assistant: "Sohbet ve yardımcı",
  test_text: "Bağlantı denemesi",
  search_intent: "Vitrin araması",
  seo_title: "Arama başlığı",
  seo_description: "Arama açıklaması",
  image_alt_text: "Alt metin",
  image_background: "Arka plan silme",
  review_summary: "Yorum özeti",
  review_reply: "Yorum yanıtı",
  question_answer: "Soru yanıtı",
  product_from_photo: "Fotoğraftan ürün kartı",
  focus_keyword: "Odak anahtar kelime",
  product_title: "Ürün adı",
  product_description: "Ürün açıklaması",
  category_description: "Kategori açıklaması",
  collection_description: "Koleksiyon açıklaması",
  brand_description: "Marka açıklaması",
  short_description: "Kısa açıklama",
  product_tags: "Etiket önerisi",
  product_category: "Kategori önerisi",
  product_attributes: "Özellik doldurma",
  product_faq: "SSS taslağı",
  post_draft: "Blog yazısı taslağı",
  translation: "Çeviri",
  campaign_email: "E-posta bülteni metni",
  campaign_sms: "SMS kampanya metni",
  transactional_email_text: "Bilgilendirme e-postası metni",
  image_scene: "Sahneye yerleştirme",
})

export const aiTaskNameTr = (id: string): string =>
  Object.hasOwn(AI_TASK_NAMES_TR, id) ? (AI_TASK_NAMES_TR[id] ?? id) : id

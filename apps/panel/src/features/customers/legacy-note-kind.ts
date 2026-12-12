/*
 * Which of an imported order's notes a machine wrote: the old platform
 * (WooCommerce) and its plugins log payment notices, stock holds, status
 * changes and e-mails among the shop's own words. Those read as quiet rows
 * in the notes feed; a person's note stays a note. Plain heuristics on the
 * text; a note they miss only looks like a person's.
 */

/** "PAYTR NOTIFICATION - …", "IYZICO: …": a provider's capitals before a dash or colon. */
const PROVIDER_PREFIX = /^[A-ZÇĞİÖŞÜ0-9_]{3,}(?: [A-ZÇĞİÖŞÜ0-9_]{2,})*\s*[-:–]/u

/** WooCommerce's and its plugins' own sentences, Turkish and English. */
const MACHINE_PHRASES = [
  /stok bekletme/i,
  /durumundan .* durumun(?:a|da) geçirildi/i,
  /durumu .* olarak değiştirildi/i,
  /e-postası gönderildi/i,
  /stok seviyes/i,
  /stok düzeyleri/i,
  /stok(?:u|ları)? (?:azaltıldı|artırıldı)/i,
  /kargo kaydı açıldı/i,
  /takip numarası \(otomatik/i,
  /: teslim edildi/i,
  /ödeme (?:alındı|onaylandı|başarılı)/i,
  /^order status changed/i,
  /^stock levels? (?:reduced|increased)/i,
  /payment (?:accepted|received|complete)/i,
  /^held stock/i,
  /email (?:was )?sent/i,
]

export function isMachineNote(text: string): boolean {
  const first = text.trimStart()
  return PROVIDER_PREFIX.test(first) || MACHINE_PHRASES.some((phrase) => phrase.test(first))
}

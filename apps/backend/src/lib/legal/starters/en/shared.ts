import type { Block } from "../../../content"
import { CHECKED_ON, NOTE_MARK_EN, bullets, h2, h3, numbered, p } from "../blocks"
import { ARBITRATION_LIMIT } from "../shared"

/*
 * The English starters' shared pieces (docs/24 E1): the order contracts'
 * parties, the order, the right of withdrawal and the routes to settle a
 * dispute, in English. A DRAFT translation of the Turkish starters, to be
 * checked by the shop's lawyer before it is approved; the Turkish text
 * stays the one the law asks for and the shopper gets a link to it.
 */

/**
 * The English draft note, its one block: a draft, not legal advice, to be
 * reviewed by a lawyer; removed when the shop approves the text.
 */
export function draftNoteEn(questions: readonly string[]): Block {
  return {
    type: "blockquote",
    content: [
      p(
        `DRAFT: This text ${NOTE_MARK_EN} of the platform's Turkish starter and is not legal advice. Have it reviewed by your lawyer before you approve it. This box is for your shop only: it is removed when you approve the text, your customers never see it.`
      ),
      p(
        `The Turkish starter was checked against the Turkish law in force on ${CHECKED_ON}. Tokens in curly braces are filled from your shop settings and the order; dates, working days, the order table and the payment method are printed in English; amounts are in Turkish lira as charged, written as in the Turkish text (1.500,00 TL).`
      ),
      p("Points to check with your lawyer:"),
      numbered([
        "Whether an English text with a link to the Turkish text meets the requirement to inform the consumer in a clear and understandable language (Regulation on Distance Contracts art. 5, 6), and which version prevails if they differ (Law no. 805).",
        "Whether Turkish consumer law, or the law of the buyer's country, applies to a buyer resident abroad; the governing law and jurisdiction clauses.",
        ...questions,
      ]),
      p("The text outside this box is published as it is."),
    ],
  }
}

/** The line that names the Turkish text, given to the shopper by a link beside this one. */
export const TURKISH_TEXT = p(
  "This is an English translation provided for your information. The Turkish text of this document is available to you through the link shown with it, and is kept with your order."
)

export const SELLER_EN: Block = bullets([
  "Trade name: {mağaza_unvanı}",
  "Address: {adres}",
  "MERSIS number: {mersis}",
  "Tax office and tax number: {vergi_dairesi} / {vkn}",
  "Registered e-mail (KEP) address: {kep}",
  "E-mail: {e_posta}",
  "Telephone: {telefon}",
  "Website: {alan_adı}",
  "ETBIS registration number: {etbis}",
])

export const BUYER_EN: Block = bullets([
  "Name: {alıcı_adı}",
  "Delivery address: {teslimat_adresi}",
  "Billing address: {fatura_adresi}",
  "E-mail: {alıcı_e_posta}",
  "Telephone: {alıcı_telefon}",
])

export const ORDER_EN: Block[] = [
  p("Order number: {sipariş_no}, order date: {sipariş_tarihi}"),
  p("{sipariş_kalemleri}"),
  bullets([
    "Total price of the products (VAT included): {ara_toplam}",
    "Shipping fee: {kargo_ücreti}",
    "Discount: {indirim}",
    "Total amount payable (all taxes included): {toplam}",
    "Payment method: {ödeme_yöntemi}",
  ]),
]

/** The right of withdrawal (Law no. 6502 art. 48/4; Regulation art. 9–15), in short. */
export function withdrawalClauseEn(n: string): Block[] {
  return [
    h2(`${n}. Right of Withdrawal`),
    p(
      `${n}.1. The Buyer may withdraw from the contract within {iade_süresi} days without giving any reason and without paying any penalty. The period starts on the day the product is delivered to the Buyer or to a third person named by the Buyer other than the carrier; for an order delivered in several parts, on the day the last part is delivered. The Buyer may also withdraw between the conclusion of the contract and the delivery.`
    ),
    p(
      `${n}.2. The right is exercised by a clear notice to the Seller within the period, through the return request form on the order page, by e-mail to {e_posta}, by KEP to {kep}, or by post to {adres}. It is enough that the notice reaches the Seller before the period ends.`
    ),
    p(
      `${n}.3. The Buyer sends the product back to the Seller within 14 days of the notice, with its accessories and manuals, through the carrier the Seller names for returns, with the return code given when the request is accepted. Returned this way, the Buyer bears no return cost.`
    ),
    p(
      `${n}.4. The Seller refunds every payment received, delivery costs included, within 14 days, in one go, without any cost to the Buyer, to the means of payment used; payments on delivery or by bank transfer are refunded by bank transfer to an account in the Buyer's name.`
    ),
    p(
      `${n}.5. The Buyer is not liable for changes and wear caused by using the product in line with its function, technical features and instructions within the withdrawal period.`
    ),
    h3("Contracts without a right of withdrawal"),
    p(
      `${n}.6. Unless agreed otherwise, there is no right of withdrawal in the contracts listed in art. 15/1 of the Regulation, among them: goods made to the Buyer's specifications or personal needs; goods that perish quickly or may pass their expiry date; sealed goods unsealed after delivery that are unsuitable for return for health or hygiene reasons; goods mixed inseparably with other items after delivery; books, digital content and computer consumables unsealed after delivery; periodicals outside a subscription; services and intangible goods supplied at once in electronic form; services started with the Buyer's consent before the period ends. Products in these exceptions are marked on the product page; personalised products and gift cards in the order are listed at the end of this section.`
    ),
  ]
}

/** Defective goods, in short (Law no. 6502 art. 8–12, 56). */
export function defectSummaryEn(n: string): Block[] {
  return [
    h2(`${n}. Defective Products and Warranty`),
    p(
      `${n}.1. If the product is defective, the Buyer may choose one of the rights in art. 11 of the Law: withdrawal from the contract, a price reduction in proportion to the defect, free repair, or replacement with a non-defective one. The costs are borne by the Seller; repair or replacement is completed within 30 working days at the latest.`
    ),
    p(
      `${n}.2. A defect appearing within six months of delivery is presumed to have existed at delivery (art. 10). Liability for defects is subject to a two-year limitation period from delivery (art. 12). Products sold with a warranty certificate carry a warranty of at least two years (art. 56).`
    ),
  ]
}

/** Where a consumer takes a dispute (Law no. 6502 art. 68, 73, 73/A). */
export function disputeRoutesEn(n: string): Block[] {
  const { year, lira } = ARBITRATION_LIMIT
  return [
    h2(`${n}. Complaints and Disputes`),
    p(
      `${n}.1. The Buyer may first send complaints and requests to the Seller through the contact details above.`
    ),
    p(
      `${n}.2. For disputes below the monetary limit announced each year by the Ministry of Trade (${lira} for ${String(year)}), the Buyer may apply to the consumer arbitration committee of the province or district where they live or where the transaction was made (Law no. 6502 art. 68); applications can also be made through e-Devlet.`
    ),
    p(
      `${n}.3. Disputes at or above this limit go to the consumer courts, after a compulsory application to a mediator (art. 73/A). The Buyer may also bring the case in the consumer court of their own place of residence (art. 73).`
    ),
    p(`${n}.4. This text is governed by the laws of the Republic of Türkiye.`),
  ]
}

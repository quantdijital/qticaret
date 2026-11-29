import type { Block } from "../../../content"
import { bullets, h2, p } from "../blocks"
import {
  BUYER_EN,
  ORDER_EN,
  SELLER_EN,
  TURKISH_TEXT,
  defectSummaryEn,
  disputeRoutesEn,
  draftNoteEn,
  withdrawalClauseEn,
} from "./shared"

/**
 * Preliminary Information Form, in English (docs/24 E1): a DRAFT translation of the
 * Turkish starter (`../pre-information.ts`), for the `/en` checkout. Kept
 * with the order in the language accepted, filled with it.
 */
const NOTE = draftNoteEn([
  "Name the carrier for returns (5.3): the shop settings do not hold it.",
  "Whether a product sold abroad is delivered outside Türkiye, and who bears customs duties and taxes in the buyer's country.",
])

export const preInformationEn: { title: string; content: Block[] } = {
  title: "Preliminary Information Form",
  content: [
    NOTE,
    TURKISH_TEXT,
    p(
      'This form is given to the Buyer before the order is confirmed, under art. 48 of Law no. 6502 on Consumer Protection ("Law") and art. 5 of the Regulation on Distance Contracts ("Regulation").'
    ),
    h2("1. Seller"),
    SELLER_EN,
    p(
      "1.1. Complaints and objections may be sent through these contact details. The telephone line used to contact the Seller is not charged above the standard rate."
    ),
    h2("2. Buyer"),
    BUYER_EN,
    h2("3. Products, Price and Payment"),
    p(
      "3.1. The main characteristics of the products (type, model, colour, size, quantity and the like) are shown on the product page and in the table below."
    ),
    ...ORDER_EN,
    p(
      "3.2. Prices include all taxes. Additional charges such as the shipping fee and any cash-on-delivery fee are shown at the payment step before the order is confirmed. No charge not shown there may be asked of the Buyer, and no additional payment the Buyer has not expressly agreed to is collected."
    ),
    p(
      "3.3. Card details are entered on the payment institution's secure payment page and are not passed to the Seller. For payments in instalments, the number of instalments and any interest are shown before the payment is confirmed."
    ),
    h2("4. Delivery"),
    p(
      "4.1. The products are sent by carrier to the delivery address given by the Buyer, handed to the carrier within {hazırlama_süresi} of the payment's confirmation and usually delivered within {kargo_süresi}. Delivery never takes longer than 30 days from the order reaching the Seller."
    ),
    p(
      "4.2. If the Seller learns that it cannot deliver the order, it informs the Buyer within 3 days and refunds every payment within 14 days of that notice. The Seller bears the risk of loss and damage until the product is delivered to the Buyer or a person named by the Buyer other than the carrier."
    ),
    ...withdrawalClauseEn("5"),
    ...defectSummaryEn("6"),
    ...disputeRoutesEn("7"),
    h2("8. Confirmation"),
    p(
      "8.1. This form is an integral part of the distance sales agreement. Confirming the order places the Buyer under an obligation to pay; the Buyer confirms having read this form at the payment step, before the order is confirmed."
    ),
    p(
      "8.2. A copy of this form and of the distance sales agreement filled with the order's details can be viewed at any time through the link in the order confirmation e-mail and on the order page. The Seller keeps the records on information, delivery and withdrawal for 3 years."
    ),
    bullets(["Form date: {sipariş_tarihi}", "Order number: {sipariş_no}"]),
  ],
}

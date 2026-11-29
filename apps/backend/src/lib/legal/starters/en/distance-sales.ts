import type { Block } from "../../../content"
import { h2, p } from "../blocks"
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
 * Distance Sales Agreement, in English (docs/24 E1): a DRAFT translation of
 * the Turkish starter (`../distance-sales.ts`), for the `/en` checkout.
 * Kept with the order in the language accepted, filled with it.
 */
const NOTE = draftNoteEn([
  "Name the carrier for returns (6.3): the shop settings do not hold it.",
  "Who bears the cost of sending again a parcel that could not be delivered (4.3).",
  "Whether separate terms are needed for business buyers who give a tax number for the invoice.",
])

export const distanceSalesEn: { title: string; content: Block[] } = {
  title: "Distance Sales Agreement",
  content: [
    NOTE,
    TURKISH_TEXT,
    h2("1. Parties"),
    p("1.1. Seller:"),
    SELLER_EN,
    p("1.2. Buyer:"),
    BUYER_EN,
    p(
      '1.3. In this contract, Law no. 6502 on Consumer Protection is referred to as the "Law" and the Regulation on Distance Contracts as the "Regulation".'
    ),
    h2("2. Subject"),
    p(
      "2.1. This contract covers the sale and delivery of the products in order {sipariş_no}, placed electronically by the Buyer on {sipariş_tarihi} through the Seller's website {alan_adı}, and the parties' rights and obligations arising from it, under the Law, the Regulation and Law no. 6563 on the Regulation of Electronic Commerce."
    ),
    p(
      "2.2. The Preliminary Information Form is an integral part of this contract. Where the two differ, the provision more favourable to the Buyer applies."
    ),
    h2("3. Products, Price and Payment"),
    ...ORDER_EN,
    p(
      "3.1. Prices include all taxes and are those at the moment the order is confirmed; the Seller cannot raise the price of a confirmed order. Additional charges were shown at the payment step before the order was confirmed; no additional payment the Buyer has not expressly agreed to is collected, and any collected is refunded at once."
    ),
    p(
      "3.2. For bank transfer payments, the amount must reach the Seller's account within the period shown at the payment step; otherwise the order is cancelled and the contract is deemed not concluded."
    ),
    h2("4. Delivery"),
    p(
      "4.1. The products are sent to the delivery address in the order by the Seller's contracted carrier, handed to it within {hazırlama_süresi} of the payment's confirmation and usually delivered within {kargo_süresi}; never later than 30 days from the order reaching the Seller."
    ),
    p(
      "4.2. If the Seller does not deliver within this period, the Buyer may terminate the contract; the Seller then refunds every payment, delivery costs included, within 14 days of the notice, with statutory interest."
    ),
    p(
      "4.3. A product that cannot be delivered because the address is incomplete or wrong, or is not collected from the carrier's branch in time, returns to the Seller, who contacts the Buyer: as the Buyer prefers, the product is sent again or the order is cancelled and refunded."
    ),
    h2("5. Obligations of the Parties"),
    p(
      "5.1. The Buyer confirms that the identity, contact, delivery and billing details given are correct and that the means of payment used is their own or one they are authorised to use."
    ),
    p(
      "5.2. The Seller delivers the products as described in the order, sound and complete, with a warranty certificate and Turkish manual where the law requires; confirms the order electronically without delay; and keeps the records on information, delivery and withdrawal for 3 years."
    ),
    ...withdrawalClauseEn("6"),
    ...defectSummaryEn("7"),
    h2("8. Force Majeure"),
    p(
      "8.1. A party unable to perform in time because of events beyond its control that could not be foreseen or prevented (natural disaster, epidemic, war, general strike, decisions of public authorities and the like) informs the other party without delay. Force majeure does not take away the Buyer's rights under the Law and the Regulation."
    ),
    h2("9. Notices and Personal Data"),
    p(
      "9.1. Notices are made through the Seller's contact details above and the e-mail address and telephone number given by the Buyer in the order. Commercial electronic messages are sent only with the Buyer's separate consent, which can be withdrawn at any time free of charge."
    ),
    p(
      "9.2. The Buyer's personal data are processed under Law no. 6698 on the Protection of Personal Data, as described in the Seller's privacy notice."
    ),
    ...disputeRoutesEn("10"),
    h2("11. Entry into Force"),
    p(
      "11.1. This contract is concluded and enters into force on {sipariş_tarihi}, when the Buyer confirms the Preliminary Information Form and this contract electronically at the payment step and completes the order. Its copy filled with the order's details can be viewed at any time through the link in the order confirmation e-mail and on the order page."
    ),
  ],
}

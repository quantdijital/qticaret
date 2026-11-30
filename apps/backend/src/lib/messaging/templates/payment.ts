import type { EditSpec } from "../editable/types"
import { messageText } from "../texts"
import { editedBody, withBody } from "./edited-body"
import type { MessageTemplate } from "./types"

/** A cart whose payment was refused, still there to pay. */
export interface PaymentFailedVars {
  customerName: string
  total: string
  /** The storefront's cart, or null until a domain is set. */
  cartUrl: string | null
}

// Optional: no order was made, the storefront said so at the time (adr/0036 Ek 2026-11-10)
const EDIT: EditSpec<PaymentFailedVars> = {
  group: "order",
  required: false,
  tokens: { mağaza_adı: "shop", müşteri_adı: "name", toplam: "total" },
  fields: {
    subject: "payment_failed.subject",
    preheader: "payment_failed.preheader",
    heading: "payment_failed.heading",
    intro: "payment_failed.intro",
  },
  values: (vars, brand) => ({ shop: brand.shopName, name: vars.customerName, total: vars.total }),
}

/** "Ödemeniz tamamlanamadı": no order was placed; the cart can be paid again. */
export const paymentFailed: MessageTemplate<PaymentFailedVars> = {
  name: "payment.failed",
  kind: "transactional",
  channels: ["email"],
  retry: true,
  editable: EDIT,
  ...withBody(
    editedBody(EDIT, ["cart_link"], "footer.order", (vars) => ({
      cart_link: [
        { kind: "button", label: messageText("payment_failed.button"), url: vars.cartUrl },
        { kind: "note", text: messageText("payment_failed.note") },
      ],
    }))
  ),
  sample: { customerName: "Ayşe", total: "₺389,80", cartUrl: "https://magaza.example/sepet" },
}

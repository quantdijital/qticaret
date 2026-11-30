import type { EditSpec } from "../editable/types"
import { messageText } from "../texts"
import { editedBody, withBody } from "./edited-body"
import type { MessageTemplate } from "./types"

/** The link to a guest's order, asked for from the storefront (adr/0037 §2). */
export interface OrderLinkVars {
  number: string
  customerName: string
  orderUrl: string
  /** How many days the link opens the order. */
  days: number
}

/** Required: the shopper asked for it, and nothing else opens a guest's order. */
const EDIT: EditSpec<OrderLinkVars> = {
  group: "order",
  required: true,
  tokens: { mağaza_adı: "shop", müşteri_adı: "name", sipariş_no: "number", gün_sayısı: "days" },
  fields: {
    subject: "order_link.subject",
    preheader: "order_link.preheader",
    heading: "order_link.heading",
    intro: "order_link.intro",
  },
  values: (vars, brand) => ({
    shop: brand.shopName,
    name: vars.customerName,
    number: vars.number,
    days: String(vars.days),
  }),
}

/**
 * "Siparişinizin bağlantısı": the order's page with its key, to the
 * order's own address only. Whoever asked learns nothing either way.
 */
export const orderLink: MessageTemplate<OrderLinkVars> = {
  name: "order.access_link",
  kind: "transactional",
  channels: ["email"],
  // The loader makes the key again from the order: a retry carries no secret of the event's
  retry: true,
  editable: EDIT,
  ...withBody(
    editedBody(EDIT, ["order_link"], "footer.order", (vars) => ({
      order_link: [
        { kind: "button", label: messageText("order.view"), url: vars.orderUrl },
        { kind: "note", text: messageText("order_link.ignore") },
      ],
    }))
  ),
  sample: {
    number: "1042",
    customerName: "Ayşe",
    orderUrl: "https://magaza.example/siparis/order_ornek?token=ornek",
    days: 30,
  },
}

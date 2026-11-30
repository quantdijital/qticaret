import { model } from "@medusajs/framework/utils"
import { SUPPORT_CATEGORIES } from "@qticaret/types/control-plane"
import { SupportMessage } from "./support-message"

/**
 * A shop's support request (adr/0061 Ek "Destek talepleri"): opened by the
 * shop's owner in its panel, answered by staff here. `tenant_id` is the
 * signature's, never a body's. `last_public_from` says who owes the next
 * word (the shop's state). The read marks are one each side: the shop's
 * (its owners together) and the staff's (the team together).
 */
export const SupportRequest = model
  .define("support_request", {
    id: model.id({ prefix: "supreq" }).primaryKey(),
    /** The shop's own running number ("Talep #12"), given under the shop's lock. */
    number: model.number(),
    tenant_id: model.text(),
    subject: model.text(),
    category: model.enum([...SUPPORT_CATEGORIES]),
    status: model.enum(["open", "closed"]).default("open"),
    last_public_from: model.enum(["shop", "staff"]).default("shop"),
    /** The shop user who opened it: their id and the name staff see. */
    opened_by_id: model.text(),
    opened_by_name: model.text(),
    assignee_id: model.text().nullable(),
    last_message_at: model.dateTime(),
    last_shop_at: model.dateTime(),
    last_staff_at: model.dateTime().nullable(),
    shop_read_at: model.dateTime().nullable(),
    staff_read_at: model.dateTime().nullable(),
    closed_at: model.dateTime().nullable(),
    message_count: model.number().default(0),
    messages: model.hasMany(() => SupportMessage, { mappedBy: "request" }),
  })
  .indexes([
    { on: ["tenant_id", "number"], unique: true, where: "deleted_at IS NULL" },
    { on: ["tenant_id", "last_message_at"], where: "deleted_at IS NULL" },
    { on: ["status", "last_message_at"], where: "deleted_at IS NULL" },
  ])

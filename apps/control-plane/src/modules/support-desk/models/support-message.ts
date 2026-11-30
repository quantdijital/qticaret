import { model } from "@medusajs/framework/utils"
import { SupportRequest } from "./support-request"

/**
 * One message on a support request: the shop's, a staff reply, or a staff
 * internal note (`internal`, never sent to the shop). Plain text; the
 * author's name as it was when written (a staff member's, or the shop
 * user's), their id beside it.
 */
export const SupportMessage = model
  .define("support_message", {
    id: model.id({ prefix: "supmsg" }).primaryKey(),
    side: model.enum(["shop", "staff"]),
    internal: model.boolean().default(false),
    author_id: model.text(),
    author_name: model.text(),
    body: model.text(),
    request: model.belongsTo(() => SupportRequest, { mappedBy: "messages" }),
  })
  .indexes([{ on: ["request_id", "created_at"], where: "deleted_at IS NULL" }])

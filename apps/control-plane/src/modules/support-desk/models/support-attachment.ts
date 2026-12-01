import { model } from "@medusajs/framework/utils"
import { SUPPORT_IMAGE_TYPES } from "@qticaret/types/control-plane"

/**
 * An image on a support request (adr/0061 Ek "Destek talepleri",
 * 2026-12-01): uploaded by the shop or a staff member, re-encoded before it
 * was kept. Pending (no `message_id`) until the message that carries it is
 * sent; dropped after a day if it never is. `tenant_id` is the request's
 * shop (the signer's for a shop's upload). Its bytes are the `data`
 * column, written and read by the module's own statements only: the
 * migration adds it (`bytea`, which the model language has no type for),
 * so no generated read ever loads them.
 */
export const SupportAttachment = model
  .define("support_attachment", {
    id: model.id({ prefix: "supatt" }).primaryKey(),
    tenant_id: model.text(),
    request_id: model.text().nullable(),
    message_id: model.text().nullable(),
    side: model.enum(["shop", "staff"]),
    /** The staff member's user id; the shop's own id for a shop's upload. */
    uploader_id: model.text(),
    mime_type: model.enum([...SUPPORT_IMAGE_TYPES]),
    size: model.number(),
    width: model.number(),
    height: model.number(),
  })
  .indexes([
    { on: ["message_id"], where: "deleted_at IS NULL" },
    { on: ["request_id"], where: "deleted_at IS NULL" },
    { on: ["side", "uploader_id"], where: "deleted_at IS NULL AND message_id IS NULL" },
    { on: ["tenant_id"], where: "deleted_at IS NULL" },
  ])

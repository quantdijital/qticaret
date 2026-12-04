import { model } from "@medusajs/framework/utils"

/**
 * An e-mail address of a person erased here (KVKK), kept only as a keyed
 * digest (`erasedEmailKeyOf`): a migration run writes an old order sent
 * from it in erased form, a guest's or one never imported before too.
 * Holds no address and cannot be turned back into one.
 */
export const ErasedContact = model
  .define("migration_erased_contact", {
    id: model.id({ prefix: "merc" }).primaryKey(),
    digest: model.text(),
  })
  .indexes([{ on: ["digest"], unique: true, where: "deleted_at IS NULL" }])

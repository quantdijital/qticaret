import { model } from "@medusajs/framework/utils"
import { languageColumns } from "../../../lib/translations/dml"

/**
 * A customer message as the shop worded it (adr/0036 Ek 2026-11-10): its
 * own subject, preview line, title, opening text and SMS, each null for
 * the platform's default, and whether it goes at all. One row per
 * template; a required template is sent whatever `enabled` says. Plain
 * text with `{belirteç}`s, checked on save; never HTML.
 *
 * Languages (adr/0089, docs/24 E3): the default language's row is the
 * source and holds the switch; another language's words are a sibling row
 * (`source_id`, same `template`, one per language) whose `enabled` is
 * never read.
 */
export const MessageTemplateText = model
  .define("message_template_text", {
    id: model.id({ prefix: "mtxt" }).primaryKey(),
    ...languageColumns(),
    source: model.belongsTo(() => MessageTemplateText, { mappedBy: "translations" }).nullable(),
    translations: model.hasMany(() => MessageTemplateText, { mappedBy: "source" }),
    /** The template's name (`order.shipped`). */
    template: model.text(),
    enabled: model.boolean().default(true),
    subject: model.text().nullable(),
    preheader: model.text().nullable(),
    heading: model.text().nullable(),
    intro: model.text().nullable(),
    sms: model.text().nullable(),
    /**
     * The e-mail's layout in blocks (docs/27 M3), checked on save; null: the
     * classic layout. Never HTML: the renderer escapes every value.
     */
    body: model.json().nullable(),
    /** The staff member who saved it last. */
    updated_by: model.text().nullable(),
  })
  .cascades({ delete: ["translations"] })
  .indexes([
    { on: ["source_id", "locale"], unique: true, where: "source_id IS NOT NULL" },
    { on: ["template"], unique: true, where: "source_id IS NULL" },
  ])

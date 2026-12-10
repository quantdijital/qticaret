import { model } from "@medusajs/framework/utils"
import {
  CP_SIDEBAR_MODES,
  CP_THEME_DENSITIES,
  CP_THEME_MODES,
  CP_THEME_RADII,
  CP_THEME_SIDEBARS,
  CP_THEME_SURFACES,
} from "@qticaret/types/control-plane"

/**
 * The control plane panel's look (adr/0061 §1.4, Ek 2026-12-10): one row,
 * `key = 'platform'`, set by the owner. No row: the defaults
 * (`CP_APPEARANCE_DEFAULTS`). The images are named by id; their bytes are
 * `cp_appearance_image`'s.
 */
export const CpAppearance = model
  .define("cp_appearance", {
    id: model.id({ prefix: "cpapr" }).primaryKey(),
    key: model.enum(["platform"]),
    brand_color: model.text(),
    radius: model.enum([...CP_THEME_RADII]),
    density: model.enum([...CP_THEME_DENSITIES]),
    mode: model.enum([...CP_THEME_MODES]),
    sidebar: model.enum([...CP_THEME_SIDEBARS]),
    sidebar_mode: model.enum([...CP_SIDEBAR_MODES]),
    surface: model.enum([...CP_THEME_SURFACES]),
    logo_light_id: model.text().nullable(),
    logo_dark_id: model.text().nullable(),
    favicon_id: model.text().nullable(),
    /** The owner's user id who saved it last. */
    updated_by: model.text().nullable(),
  })
  .indexes([{ on: ["key"], unique: true, where: "deleted_at IS NULL" }])

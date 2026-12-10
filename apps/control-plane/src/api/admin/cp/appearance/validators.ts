import { z } from "@medusajs/framework/zod"
import {
  CP_SIDEBAR_MODES,
  CP_THEME_DENSITIES,
  CP_THEME_MODES,
  CP_THEME_RADII,
  CP_THEME_SIDEBARS,
  CP_THEME_SURFACES,
} from "@qticaret/types/control-plane"

const imageId = z
  .string()
  .regex(/^cpimg_[A-Za-z0-9]{1,60}$/, "cp.appearance_image_unknown")
  .nullable()

/** The panel's look as the owner saves it (adr/0061 Ek 2026-12-10): every field, strictly. */
export const PostCpAppearance = z
  .object({
    brand_color: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^#[0-9a-f]{6}$/, "cp.appearance_color_invalid"),
    radius: z.enum(CP_THEME_RADII),
    density: z.enum(CP_THEME_DENSITIES),
    mode: z.enum(CP_THEME_MODES),
    sidebar: z.enum(CP_THEME_SIDEBARS),
    sidebar_mode: z.enum(CP_SIDEBAR_MODES),
    surface: z.enum(CP_THEME_SURFACES),
    logo_light_id: imageId,
    logo_dark_id: imageId,
    favicon_id: imageId,
  })
  .strict()
export type PostCpAppearanceType = z.infer<typeof PostCpAppearance>

/** One's own light or dark; null follows the platform's default. */
export const PostCpPreferences = z
  .object({ color_mode: z.enum(CP_THEME_MODES).nullable() })
  .strict()
export type PostCpPreferencesType = z.infer<typeof PostCpPreferences>

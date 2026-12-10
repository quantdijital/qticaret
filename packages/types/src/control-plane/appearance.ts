import { z } from "zod"

/**
 * The control plane panel's look (adr/0061 §1.4, Ek 2026-12-10): one
 * record for the platform, set by the owner, read by every member and,
 * before sign-in, by the sign-in, invitation and setup pages. The same
 * choices as a shop panel's appearance (docs/18 §5) plus the light and
 * dark logos and the site icon, which are images the control plane keeps
 * itself and serves from its own origin. Each member picks light, dark or
 * the system for themselves; the platform's `mode` is the default.
 *
 * The lists mirror `@qticaret/types` `appearance.ts` (that ES module is not
 * loadable by the Medusa apps); the panel's test holds them equal.
 */

export const CP_THEME_RADII = ["sharp", "soft", "round"] as const
export const CP_THEME_DENSITIES = ["comfortable", "compact"] as const
export const CP_THEME_MODES = ["light", "dark", "system"] as const
export const CP_THEME_SIDEBARS = ["dark", "light", "brand"] as const
export const CP_SIDEBAR_MODES = ["expanded", "collapsed", "auto"] as const
export const CP_THEME_SURFACES = ["brand", "neutral", "warm", "cool"] as const
export type CpThemeMode = (typeof CP_THEME_MODES)[number]

/** The three images: the logo on a light ground, on a dark ground, the browser tab's icon. */
export const CP_APPEARANCE_IMAGE_KINDS = ["logo_light", "logo_dark", "favicon"] as const
export type CpAppearanceImageKind = (typeof CP_APPEARANCE_IMAGE_KINDS)[number]

/** One image as sent. JPEG, PNG or WebP by its bytes; SVG, ICO, GIF refused. */
export const CP_APPEARANCE_IMAGE_MAX_BYTES = 2 * 1024 * 1024
/** One image as kept, after it was drawn again. */
export const CP_APPEARANCE_IMAGE_STORED_MAX_BYTES = 4 * 1024 * 1024
/** A logo's longest side as kept. */
export const CP_APPEARANCE_LOGO_MAX_SIDE = 1024
/** The site icon: a square of this many pixels, always a PNG. */
export const CP_APPEARANCE_FAVICON_SIDE = 256
/** Uploaded images not (yet) chosen, kept at most this many at once. */
export const CP_APPEARANCE_PENDING_MAX = 12

export const CP_APPEARANCE_PATHS = {
  /** GET (every member), POST (the owner). */
  settings: "/admin/cp/appearance",
  /** GET, no session: what the sign-in page paints. */
  public: "/admin/cp/appearance/public",
  /** GET `/:id`, no session: an image's bytes. */
  images: "/admin/cp/appearance/images",
  /** POST `/:kind`, the owner: an image's bytes as the body. */
  uploads: "/admin/cp/appearance/uploads",
} as const

const IMAGE_ID = /^cpimg_[A-Za-z0-9]{1,60}$/

export const cpAppearanceImageIdSchema = z.string().regex(IMAGE_ID, "must be an image id")

/** Where an image is served: the control plane's own origin, never another. */
export const cpAppearanceImageUrl = (id: string): string => `${CP_APPEARANCE_PATHS.images}/${id}`

export const cpAppearanceSettingsSchema = z.strictObject({
  brand_color: z.string().regex(/^#[0-9a-f]{6}$/, "cp.appearance_color_invalid"),
  radius: z.enum(CP_THEME_RADII),
  density: z.enum(CP_THEME_DENSITIES),
  mode: z.enum(CP_THEME_MODES),
  sidebar: z.enum(CP_THEME_SIDEBARS),
  sidebar_mode: z.enum(CP_SIDEBAR_MODES),
  surface: z.enum(CP_THEME_SURFACES),
  logo_light_id: cpAppearanceImageIdSchema.nullable(),
  logo_dark_id: cpAppearanceImageIdSchema.nullable(),
  favicon_id: cpAppearanceImageIdSchema.nullable(),
})
export type CpAppearanceSettings = z.infer<typeof cpAppearanceSettingsSchema>

/**
 * Until the owner saves one: the look the control plane always had,
 * indigo-violet where a shop panel's default is blue.
 */
export const CP_APPEARANCE_DEFAULTS: CpAppearanceSettings = {
  brand_color: "#5b21b6",
  radius: "soft",
  density: "comfortable",
  mode: "system",
  sidebar: "dark",
  sidebar_mode: "expanded",
  surface: "brand",
  logo_light_id: null,
  logo_dark_id: null,
  favicon_id: null,
}

/** `GET /admin/cp/appearance/public`: the look only, nothing about who set it. */
export const cpAppearancePublicResponseSchema = z.strictObject({
  appearance: cpAppearanceSettingsSchema,
})

/** `GET`/`POST /admin/cp/appearance`: the look, when and by whom it was last set. */
export const cpAppearanceResponseSchema = z.strictObject({
  appearance: cpAppearanceSettingsSchema,
  updated_at: z.string().nullable(),
  updated_by: z.string().nullable(),
})
export type CpAppearanceResponse = z.infer<typeof cpAppearanceResponseSchema>

export const cpAppearanceImageSchema = z.strictObject({
  id: cpAppearanceImageIdSchema,
  kind: z.enum(CP_APPEARANCE_IMAGE_KINDS),
  mime_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  width: z.int().min(1),
  height: z.int().min(1),
})
export type CpAppearanceImage = z.infer<typeof cpAppearanceImageSchema>

/** `POST /admin/cp/appearance/uploads/:kind`: the kept image, not yet chosen. */
export const cpAppearanceUploadResponseSchema = z.strictObject({ image: cpAppearanceImageSchema })

import { z } from "@medusajs/framework/zod"
import { EMAIL_DESIGN_DEFAULTS, EMAIL_FONT_NAMES } from "../../../lib/email-design/brand"
import type { EmailDesignSettings, EmailFont } from "../../../lib/email-design/brand"
import { defineSection, isCleanText } from "./define"

/**
 * The look every block e-mail shares (docs/27 §4, M3): one place for the
 * colour, the font, the logo and the line under the footer. The logo and
 * the brand colour themselves are the storefront's (Ayarlar > Görünüm).
 */
export const emailDesignSection = defineSection<EmailDesignSettings>(
  "email_design",
  {
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, { message: "platform_settings.color_invalid" })
      .nullable(),
    font: z.enum(EMAIL_FONT_NAMES as [EmailFont, ...EmailFont[]]),
    show_logo: z.boolean(),
    footer_text: z
      .string()
      .trim()
      .max(300)
      .refine((value) => isCleanText(value), { message: "platform_settings.text_invalid" })
      .transform((value) => (value === "" ? null : value))
      .nullable(),
    allow_html_block: z.boolean(),
  },
  EMAIL_DESIGN_DEFAULTS
)

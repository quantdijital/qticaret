/**
 * How every block e-mail of the shop looks (docs/27 §4: "marka ayarları
 * tek yerde"): the colour, the font, the logo and a line under every
 * footer. Fonts are the ones every mail client has; a web font would need
 * a remote stylesheet that Outlook ignores and Gmail strips.
 */

export const EMAIL_FONTS = {
  arial: "Arial, Helvetica, sans-serif",
  helvetica: "'Helvetica Neue', Helvetica, Arial, sans-serif",
  verdana: "Verdana, Geneva, sans-serif",
  tahoma: "Tahoma, Verdana, sans-serif",
  trebuchet: "'Trebuchet MS', Helvetica, sans-serif",
  georgia: "Georgia, 'Times New Roman', serif",
  times: "'Times New Roman', Times, serif",
} as const
export type EmailFont = keyof typeof EMAIL_FONTS
export const EMAIL_FONT_NAMES = Object.keys(EMAIL_FONTS) as EmailFont[]

/** The shop's stored choice (the `email_design` settings section). */
export interface EmailDesignSettings {
  /** `#rrggbb`; null: the storefront's brand colour (Ayarlar > Görünüm). */
  color: string | null
  font: EmailFont
  /** The logo above (Ayarlar > Görünüm); off: the shop's name. */
  show_logo: boolean
  /** A line of the shop's own under every footer ("Bizi tercih ettiğiniz için teşekkürler"). */
  footer_text: string | null
  /** The HTML block in the block editor (marketing e-mails only); off unless the shop opens it. */
  allow_html_block: boolean
}

export const EMAIL_DESIGN_DEFAULTS: EmailDesignSettings = {
  color: null,
  font: "arial",
  show_logo: true,
  footer_text: null,
  allow_html_block: false,
}

/** What the renderer draws with: the settings joined with the shop's own details. */
export interface EmailBrand {
  shopName: string
  logoUrl: string | null
  /** `#rrggbb`, already checked. */
  color: string
  fontStack: string
  footerText: string | null
  contactEmail: string | null
  contactPhone: string | null
}

const HEX = /^#[0-9a-f]{6}$/i

export function emailBrandOf(
  shop: {
    shopName: string
    logoUrl: string | null
    color: string
    contactEmail: string | null
    contactPhone: string | null
  },
  settings: EmailDesignSettings
): EmailBrand {
  const color = settings.color ?? shop.color
  return {
    shopName: shop.shopName,
    logoUrl: settings.show_logo ? shop.logoUrl : null,
    color: HEX.test(color) ? color : "#111827",
    // A stored row older than a font taken off the list reads as the default
    fontStack:
      (EMAIL_FONTS as Readonly<Record<string, string | undefined>>)[settings.font] ??
      EMAIL_FONTS.arial,
    footerText: settings.footer_text,
    contactEmail: shop.contactEmail,
    contactPhone: shop.contactPhone,
  }
}

/** Black or white text, whichever reads on the colour (WCAG's relative luminance). */
export function textOn(color: string): string {
  const channel = (start: number) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  return luminance > 0.4 ? "#111827" : "#ffffff"
}

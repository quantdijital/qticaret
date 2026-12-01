/** `email_design` (docs/27 M3): the look every block e-mail of the shop shares. */
export interface EmailDesignSettings {
  /** `#rrggbb`; null: the storefront's brand colour. */
  color: string | null
  font: EmailFont
  show_logo: boolean
  footer_text: string | null
  /** The HTML block in the block editor (Gelişmiş); off unless the shop opens it. */
  allow_html_block: boolean
}

/** The fonts every mail client has (the backend's `EMAIL_FONTS`). */
export const EMAIL_FONTS = [
  "arial",
  "helvetica",
  "verdana",
  "tahoma",
  "trebuchet",
  "georgia",
  "times",
] as const
export type EmailFont = (typeof EMAIL_FONTS)[number]

export const HEX_COLOR = /^#[0-9a-f]{6}$/i

/** The e-mail's own colour a shop starts from (a value saved for its mails, not the panel's look). */
export const DEFAULT_EMAIL_COLOR = "#111827"

/** What is saved: an empty footer line kept as none. */
export function brandToSave(values: EmailDesignSettings): EmailDesignSettings {
  const footer = values.footer_text?.trim() ?? ""
  return { ...values, footer_text: footer === "" ? null : footer }
}

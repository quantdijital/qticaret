import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { emailBrandOf } from "../../lib/email-design/brand"
import type { EmailBrand, EmailDesignSettings } from "../../lib/email-design/brand"
import { emailHtmlImages } from "../../lib/email-design/html"
import { socialLinks } from "../../lib/email-design/resolve"
import type { DesignLookups } from "../../lib/email-design/resolve"
import { designRefs } from "../../lib/email-design/schema"
import type { EmailDesign } from "../../lib/email-design/schema"
import { ValidationError } from "../../lib/errors"
import type { Brand } from "../../lib/messaging/templates"
import { messageText } from "../../lib/messaging/texts"
import { promotionState } from "../../lib/popups/eligibility"
import type { PopupPromotion } from "../../lib/popups/eligibility"
import { PLATFORM_SETTINGS_MODULE } from "../../modules/platform-settings"
import type { LegalSettings } from "../../modules/platform-settings/sections"
import type PlatformSettingsModuleService from "../../modules/platform-settings/service"
import { productCards } from "../campaigns/cards"
import { mediaOf } from "../content/rules"
import { promotionsById } from "../popups/promotions"

/**
 * What a block e-mail reads from the shop's records (docs/27 §5.2): on
 * save, that its pictures, products and promotions are the shop's own; at
 * send time, what they show now. Nothing outside the shop is read: no
 * address a block holds is ever fetched.
 */

/** A save's check: the pictures are the media library's, the products published, the promotions coded. */
export async function assertDesignRecords(
  container: MedusaContainer,
  doc: EmailDesign,
  field: string
): Promise<void> {
  const refs = designRefs(doc)
  await mediaOf(container, refs.images, field)
  if (refs.products.length > 0) {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "product",
      fields: ["id"],
      filters: { id: refs.products, status: "published" },
    })
    if (data.length < refs.products.length) {
      throw new ValidationError("email_design.product_unknown", { field })
    }
  }
  if ((await promotionCodes(container, refs.promotions)).size < refs.promotions.length) {
    throw new ValidationError("email_design.coupon_unknown", { field })
  }
}

/**
 * A save's check of the HTML block: taken only while the shop has it on
 * (`email_design.allow_html_block`). One saved before it was turned off
 * still draws, cleaned again where it is drawn.
 */
export async function assertHtmlAllowed(
  container: Pick<MedusaContainer, "resolve">,
  doc: EmailDesign,
  field: string
): Promise<void> {
  if (!doc.blocks.some((each) => each.kind === "html")) {
    return
  }
  const settings = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("email_design")) as unknown as EmailDesignSettings
  if (!settings.allow_html_block) {
    throw new ValidationError("email_design.html_block_disabled", { field })
  }
}

/**
 * A save's check of the HTML blocks' pictures (adr/0050 §4, as the image
 * block): an https one is taken only from the shop's media library, so no
 * outside address (a tracking pixel) is loaded when the mail is opened. An
 * inline raster is fetched from nowhere and stays.
 */
export async function assertHtmlImages(
  container: MedusaContainer,
  doc: EmailDesign,
  field: string
): Promise<void> {
  const urls = doc.blocks
    .flatMap((each) => (each.kind === "html" ? emailHtmlImages(each.code) : []))
    .filter((src) => !src.startsWith("data:"))
  try {
    await mediaOf(container, urls, field)
  } catch (error) {
    if (error instanceof ValidationError && error.safeMessage === "content.image_unknown") {
      throw new ValidationError("email_design.html_image_unknown", { field })
    }
    throw error
  }
}

/**
 * Whether a promotion's code may go out in a mass e-mail: coded (not
 * automatic), active, its campaign not ended (one yet to start may be
 * announced), not used up, and never a code meant for one person.
 */
export function isMailablePromotion(promotion: PopupPromotion, now: Date): boolean {
  if (!promotion.code || promotion.is_automatic) {
    return false
  }
  const state = promotionState(promotion, now)
  return state === "live" || state === "not_started"
}

/** The promotions' codes; one without a code (automatic), not active, ended or gone is left out. */
export async function promotionCodes(
  container: Pick<MedusaContainer, "resolve">,
  ids: readonly string[],
  now = new Date()
): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map()
  }
  const rows = await promotionsById(container, ids)
  return new Map(
    [...rows.values()].flatMap((row) =>
      row.code && isMailablePromotion(row, now) ? [[row.id, row.code] as const] : []
    )
  )
}

/** The shop's look for its e-mails: the stored choice over the storefront's logo and colour. */
export async function emailBrandRead(
  container: Pick<MedusaContainer, "resolve">,
  brand: Brand
): Promise<EmailBrand> {
  const settings = (await container
    .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    .getSection("email_design")) as unknown as EmailDesignSettings
  return emailBrandOf(brand, settings)
}

/** Everything the blocks show, read now: products with today's price, codes, profiles. */
export async function designLookups(
  container: MedusaContainer,
  doc: EmailDesign,
  input: {
    link: (href: string) => string | null
    fill: (text: string) => string
    legal: LegalSettings
    currency?: string
  }
): Promise<DesignLookups> {
  const refs = designRefs(doc)
  const [products, coupons] = await Promise.all([
    productCards(container, refs.products, input.link, input.currency),
    promotionCodes(container, refs.promotions),
  ])
  return {
    link: input.link,
    fill: input.fill,
    products,
    coupons,
    social: socialLinks(input.legal.same_as),
    couponLabel: messageText("design.coupon"),
  }
}

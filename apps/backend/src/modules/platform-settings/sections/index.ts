import { accountingSection } from "./accounting"
import { aiCreditsSection } from "./ai-credits"
import { aiNotesSection } from "./ai-notes"
import { aiGuidanceSection } from "./ai-guidance"
import { aiScenesSection } from "./ai-scenes"
import { appearanceSection } from "./appearance"
import { automationsSection } from "./automations"
import { bankTransferSection } from "./bank-transfer"
import { cashOnDeliverySection } from "./cash-on-delivery"
import { bookingFlowSection } from "./booking"
import { catalogSection } from "./catalog"
import type { SectionDefinition } from "./define"
import { emailDesignSection } from "./email-design"
import { inventorySection } from "./inventory"
import { internationalSection } from "./international"
import { invoicingSection } from "./invoicing"
import { legalSection } from "./legal"
import { maintenanceSection } from "./maintenance"
import { marketingSection } from "./marketing"
import { notificationsSection } from "./notifications"
import { panelLayoutSection } from "./panel-layout"
import { paymentLinksSection } from "./payment-links"
import { paymentsSection } from "./payments"
import { productBadgesSection } from "./product-badges"
import { promotionsSection } from "./promotions"
import { returnsSection } from "./returns"
import { complianceSection } from "./compliance"
import { securitySection } from "./security"
import { seoSection } from "./seo"
import { shippingSection } from "./shipping"
import { storeSection } from "./store"
import { storefrontSection } from "./storefront"
import { themeSection } from "./theme"

export { DEFAULT_ROBOTS_TXT } from "./seo"
export type { AccountingSettings } from "./accounting"
export type { AiAddress, AiGuidanceSettings, AiTaskGuidance, AiTone } from "./ai-guidance"
export type { AiCreditsSettings } from "./ai-credits"
export type { AiScenesSettings, OwnScene } from "./ai-scenes"
export type { AppearanceSettings } from "./appearance"
export type { AutomationSettings } from "./automations"
export type { BankTransferSettings } from "./bank-transfer"
export type { CashOnDeliverySettings } from "./cash-on-delivery"
export type { BookingFlowSettings } from "./booking"
export type { CatalogSettings } from "./catalog"
export type { EmailDesignSettings } from "../../../lib/email-design/brand"
export type { InternationalSettings } from "./international"
export type { InventorySettings } from "./inventory"
export type { CarrierIdentity, InvoiceCarrier, InvoicingSettings } from "./invoicing"
export type { LegalSettings } from "./legal"
export type { MaintenanceSettings } from "./maintenance"
export type { MarketingSettings } from "./marketing"
export type { NotificationSettings, SummaryMode } from "./notifications"
export { SUMMARY_MODES } from "./notifications"
export type { PageLayout, PanelLayoutSettings } from "./panel-layout"
export type { PaymentLinkSettings } from "./payment-links"
export type { PaymentSettings } from "./payments"
export type { ProductBadgeSettings } from "./product-badges"
export type { PromotionSettings } from "./promotions"
export type { ContractedReturnCodes, ReturnsSettings } from "./returns"
export type { ComplianceSettings } from "./compliance"
export type { SecuritySettings } from "./security"
export type { SeoSettings } from "./seo"
export type { LabelFormat, ShippingManager, ShippingRate, ShippingSettings } from "./shipping"
export type { PackingSlipSettings } from "./packing-slip"
export { SHIPPING_MANAGERS } from "./shipping"
export type { StoreSettings } from "./store"
export type { StorefrontLink, StorefrontHero, StorefrontSettings, TrustIcon } from "./storefront"
export { TRUST_ICONS } from "./storefront"
export type { ThemeBackground, ThemeSettings } from "./theme"
export {
  BODY_FONTS,
  HEADING_FONTS,
  INSTALLED_THEMES,
  THEME_BACKGROUNDS,
  THEME_SETTINGS_VERSION,
} from "./theme"
export { mergePatch } from "./define"
export type { SectionDefinition } from "./define"

export const SECTIONS = {
  store: storeSection,
  seo: seoSection,
  appearance: appearanceSection,
  inventory: inventorySection,
  promotions: promotionsSection,
  payments: paymentsSection,
  bank_transfer: bankTransferSection,
  cash_on_delivery: cashOnDeliverySection,
  shipping: shippingSection,
  notifications: notificationsSection,
  marketing: marketingSection,
  // docs/27 M4: the ready-made marketing automations
  automations: automationsSection,
  accounting: accountingSection,
  invoicing: invoicingSection,
  security: securitySection,
  legal: legalSection,
  returns: returnsSection,
  compliance: complianceSection,
  storefront: storefrontSection,
  maintenance: maintenanceSection,
  theme: themeSection,
  payment_links: paymentLinksSection,
  ai_scenes: aiScenesSection,
  // "Kredi azalınca haber ver": the low-credit warning
  ai_credits: aiCreditsSection,
  ai_guidance: aiGuidanceSection,
  // adr/0093 Ek 2026-12-06: "Mağaza notları"' two switches
  ai_notes: aiNotesSection,
  catalog: catalogSection,
  booking: bookingFlowSection,
  product_badges: productBadgesSection,
  panel_layout: panelLayoutSection,
  international: internationalSection,
  email_design: emailDesignSection,
} as const

export type SectionName = keyof typeof SECTIONS

// Own keys only: `in` would also accept "toString" and "__proto__"
export const isSectionName = (value: string): value is SectionName => Object.hasOwn(SECTIONS, value)

export const sectionOf = (name: SectionName): SectionDefinition<Record<string, unknown>> =>
  SECTIONS[name] as unknown as SectionDefinition<Record<string, unknown>>

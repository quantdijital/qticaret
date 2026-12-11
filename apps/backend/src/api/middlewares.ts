import {
  allowFields,
  authenticate,
  defineMiddlewares,
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../lib/security/rate-limit"
import {
  AdminGetAttributeTemplates,
  AdminPostAttributeTemplate,
  AdminPostConvertDefinition,
  AdminUpdateAttributeTemplate,
} from "./admin/attribute-templates/validators"
import {
  AdminGetAsyncJobs,
  AdminPostAsyncJob,
  AdminPostAsyncJobCancel,
} from "./admin/async-jobs/validators"
import { AdminGetAuditLog } from "./admin/audit-log/validators"
import { AdminGetHomeSummary } from "./admin/home/summary/validators"
import { PANEL_ROUTES } from "./admin/panel-routes"
import { AdminPostRevealTaxId } from "./admin/customers/[id]/billing-profile/reveal/validators"
import { MFA_OFF_LOGIN_ROUTES } from "./http/mfa-off-login"
import { REAUTH_ROUTES } from "./http/reauth-routes"
import { STAFF_ROUTES } from "./http/staff-routes"
import { STAFF_ACCOUNT_ROUTES } from "./http/staff-account-routes"
import { SUMMARY_EMAIL_ROUTES } from "./http/summary-email-routes"
import { PUSH_DEVICE_ROUTES } from "./http/push-device-routes"
import { WEBHOOK_ROUTES } from "./http/webhook-routes"
import { AdminPostProductAttributes } from "./admin/products/[id]/attributes/validators"
import { AdminPostDescriptionFactsPreview } from "./admin/description-facts/preview/validators"
import { AdminPostBulkEditPreview } from "./admin/catalog/bulk-edit/preview/validators"
import { AdminPostProductCatalog } from "./admin/products/[id]/catalog/validators"
import { AdminPostProductStockTracking } from "./admin/products/[id]/stock-tracking/validators"
import { AdminPostProductPublishSchedule } from "./admin/products/[id]/publish-schedule/validators"
import { VariantImagesInput } from "../lib/catalog/variant-images"
import { AdminPostFeature, validateSectionBody } from "./admin/platform-settings/validators"
import { auditMutations, auditSensitiveRead } from "./http/audit"
import { storeProfileOf } from "./http/client-ip"
import { ACCOUNT_ROUTES } from "./http/account-routes"
import { SIGN_IN_EPOCH_ROUTES } from "./http/sign-in-epoch"
import { ABANDONED_CART_ROUTES } from "./http/abandoned-cart-routes"
import { ADDON_ROUTES } from "./http/addon-routes"
import { BOOKING_ROUTES } from "./http/booking-routes"
import { BOOKING_CANCEL_ROUTES } from "./http/booking-cancel-routes"
import { BOOKING_VOUCHER_ROUTES } from "./http/booking-voucher-routes"
import { BOOKING_STORE_ROUTES } from "./http/booking-store-routes"
import { RESIDENCY_ROUTES } from "./http/residency-routes"
import { EXPORT_LIMIT_ROUTES } from "./http/export-limit-routes"
import { BANK_TRANSFER_ROUTES } from "./http/bank-transfer-routes"
import { CUSTOMER_ROUTES } from "./http/customer-routes"
import { LEGACY_ORDER_ROUTES } from "./http/legacy-order-routes"
import { CUSTOMER_SEGMENT_ROUTES } from "./http/customer-segment-routes"
import { WHOLESALE_ROUTES } from "./http/wholesale-routes"
import { WHOLESALE_STORE_ROUTES } from "./http/wholesale-store-routes"
import { VARIANT_SALE_ROUTES } from "./http/variant-sale-guard"
import { CAMPAIGN_ROUTES } from "./http/campaign-routes"
import { POPUP_ROUTES } from "./http/popup-routes"
import { BRAND_ROUTES, STORE_BRAND_FIELDS } from "./http/brand-routes"
import { COLLECTION_GATES, COLLECTION_ROUTES } from "./http/collection-routes"
import { SEARCH_ROUTES } from "./http/search-routes"
import { VAT_ROUTES } from "./http/vat-routes"
import { TRANSLATION_ROUTES } from "./http/translation-routes"
import { CATALOG_SHEET_ROUTES } from "./http/catalog-sheet-routes"
import { CHARGEBACK_ROUTES } from "./http/chargeback-routes"
import { COMMUNICATION_ROUTES } from "./http/communication-routes"
import { CONTACT_ROUTES } from "./http/contact-routes"
import { ALERT_ROUTES } from "./http/alert-routes"
import { SUPPORT_DESK_ROUTES } from "./http/support-desk-routes"
import { EMAIL_LINK_ROUTES } from "./http/email-link-routes"
import { STOREFRONT_MENU_ROUTES } from "./http/storefront-menu-routes"
import { STOREFRONT_DESIGN_ROUTES } from "./http/storefront-design-routes"
import { STOREFRONT_CARD_ROUTES } from "./http/storefront-card-routes"
import { LEGAL_ROUTES } from "./http/legal-routes"
import { MAINTENANCE_ROUTES } from "./http/maintenance-routes"
import { refuseWritesInMaintenance } from "./http/maintenance-guard"
import { CORE_RETURN_ROUTES } from "./http/core-return-routes"
import { GOOGLE_ROUTES } from "./http/google-routes"
import { MARKETPLACE_ROUTES } from "./http/marketplace-routes"
import { EINVOICE_ROUTES } from "./http/einvoice-routes"
import { INVOICE_ROUTES } from "./http/invoice-routes"
import { MIGRATION_ROUTES } from "./http/migration-routes"
import { MARKETING_ROUTES } from "./http/marketing-routes"
import { ORDER_EDIT_ROUTES } from "./http/order-edit-routes"
import { ORDER_NOTE_ROUTES } from "./http/order-note-routes"
import { PAYMENT_LINK_ROUTES } from "./http/payment-link-routes"
import { RETURN_ROUTES } from "./http/return-routes"
import { REVIEW_ROUTES } from "./http/review-routes"
import { MESSAGING_ROUTES } from "./http/messaging-routes"
import { MAILBOX_ROUTES } from "./http/mailbox-routes"
import { CONTROL_PLANE_ROUTES } from "./http/control-plane-routes"
import { SUPPORT_ROUTES } from "./http/support-routes"
import { BIRFATURA_ROUTES } from "./http/birfatura-routes"
import { SHIPPING_ROUTES } from "./http/shipping-routes"
import { CONTENT_ROUTES } from "./http/content-routes"
import { AI_ROUTES } from "./http/ai-routes"
import { DEV_ROUTES } from "./http/dev-routes"
import { SENSITIVE_READS } from "./http/audit/sensitive-routes"
import { csrfProtection } from "./http/csrf"
import { platformErrorHandler } from "./http/error-handler"
import { authIdentity, authProfile, rateLimit } from "./http/rate-limit"
import { requireUserActor } from "./http/actor"
import { requestContext } from "./http/request-id"
import { rejectAmbiguousPath } from "./http/request-path"
import { adminLimitGuard, storeLimitGuard, uploadSizeGate } from "./http/request-limits"
import { securityHeaders } from "./http/security-headers"
import { localeFromQueryOnly } from "./http/store-locale"
import { validateBodyByLocale } from "./http/translation-body"
import { AdminTranslateProduct } from "./http/translation-validators"
import {
  MEDIA_ROUTES,
  STORE_MEDIA_FIELDS,
  STORE_VARIANT_IMAGE_FIELDS,
  STORE_VIDEO_FIELDS,
  restrictAdminVideoFields,
  restrictStoreMediaFields,
  restrictStoreVideoFields,
} from "./http/media-routes"
import { storeProductVideos } from "./http/store-product-videos"
import { storeProductLanguage } from "./http/store-product-language"
import { GIFT_CARD_ROUTES } from "./http/gift-card-routes"
import { GIFT_CARD_SALE_ROUTES, STORE_GIFT_PRODUCT_FIELDS } from "./http/gift-card-sale-routes"
import { ORDER_REFUND_ROUTES } from "./http/order-refund-routes"
import { MARKETPLACE_ORDER_ROUTES } from "./http/marketplace-order-guard"
import { MARKETPLACE_PACKAGE_ROUTES } from "./http/marketplace-package-routes"
import { PAYMENT_ROUTES } from "./http/payment-routes"
import { FRAUD_ROUTES } from "./http/fraud-routes"
import { TURNSTILE_ROUTES } from "./http/turnstile-routes"
import { INTEGRATION_ROUTES } from "./http/integration-routes"
import { restrictStoreGiftCardFields } from "./http/shopper-gift-cards"
import { PRICING_ROUTES } from "./http/pricing-routes"
import { PRODUCT_BOARD_ROUTES } from "./http/product-board-routes"
import { PROMOTION_ROUTES } from "./http/promotion-routes"
import { SEO_ROUTES } from "./http/seo-routes"
import { STOCK_ROUTES } from "./http/stock-routes"
import { uploadValidator } from "./http/upload-validator"
import { VIDEO_ROUTES } from "./http/video-routes"
import { guardUploadStorage, registerUploads } from "./http/plan-limit-guards"
import { PLAN_ROUTES } from "./http/plan-routes"
import { SAMPLE_CATALOG_ROUTES } from "./http/sample-catalog-routes"
import { StorePostPrivacyRequest } from "./store/customers/me/privacy-requests/validators"
import { StorePostBillingProfile } from "./store/customers/me/billing-profile/validators"
import { GetTrDistricts, GetTrNeighborhoods, GetTrProvinces } from "./tr-address/validators"
import {
  STORE_ATTRIBUTE_FIELDS,
  rejectStorePriceRows,
  rejectStoreVariantExtension,
  restrictStoreAttributeFields,
} from "./validation/attribute-fields"
import { slugHandles } from "./validation/catalog-handles"
import { rejectStoreSeoFields } from "./validation/seo-fields"
import { rejectSensitiveFields } from "./validation/sensitive-fields"
import { guardApiKeys } from "./http/api-key-guard"
import { hidePrivateAttributes } from "./http/attribute-visibility"
import { guardStaffRoles } from "./http/staff-guard"
import { STAFF_APP_ROUTES } from "./http/staff-app-routes"
import { guardAppSession } from "./http/staff-app-session"
import { guardPlanStatus } from "./http/plan-guard"
import { recordSearchTerms } from "./http/search-terms"
import { closePresignedUploads, hideJobResultFiles } from "./validation/upload-routes"
import { refuseAddressText } from "./validation/address-text"
import {
  ROOT,
  existingCartAddresses,
  existingCustomerAddress,
  validateTrAddresses,
} from "./validation/tr-address"

const CART_ADDRESSES = ["shipping_address", "billing_address"] as const

export default defineMiddlewares({
  // F2.10: sanitized error bodies with request_id, logged with redaction
  errorHandler: platformErrorHandler,
  routes: [
    // F2.10: validated request ID and log context, security headers, CSRF;
    // these run after Medusa's body parser, CORS and authentication
    {
      matcher: "/*",
      middlewares: [
        requestContext,
        rejectAmbiguousPath,
        securityHeaders,
        csrfProtection,
        uploadSizeGate,
      ],
    },
    // F2.10: rate limits per area; login, registration and reset per identity too
    {
      matcher: "/auth/*",
      methods: ["POST"],
      middlewares: [rateLimit(authProfile, { identity: authIdentity })],
    },
    {
      matcher: "/store/*",
      middlewares: [
        // docs/24 K24: the language only from `?locale=`, never x-medusa-locale
        localeFromQueryOnly,
        rateLimit(storeProfileOf),
        storeLimitGuard,
        // adr/0053 Ek 2026-11-17: a dark shop's Store API takes no sale or form
        refuseWritesInMaintenance,
        rejectSensitiveFields,
        restrictStoreAttributeFields,
        rejectStoreVariantExtension,
        // ADR-0068 §7: no price list row, a wholesale one included, by any `fields`
        rejectStorePriceRows,
        restrictStoreMediaFields,
        // adr/0069 §6: a video's public leaves one by one, never a key or the uploader
        restrictStoreVideoFields,
        rejectStoreSeoFields,
        restrictStoreGiftCardFields,
      ],
    },
    // F2.5: admin mutations are recorded once answered (adr/0011); tax ids
    // are never expanded through `fields`. F11.6: a secret API key reaches
    // only its scopes' routes, F12.6: a staff member only their role's
    // (Medusa's own authentication has run by now). adr/0061 Ek C15: a
    // restricted or suspended shop writes only its allow-list
    // (lib/plan-guard)
    {
      matcher: "/admin/*",
      middlewares: [
        rateLimit(() => RATE_LIMIT_PROFILES.admin_default),
        adminLimitGuard,
        // adr/0094 Ek 2026-12-11: an app token passes only while its session is open
        guardAppSession,
        guardApiKeys,
        guardStaffRoles,
        guardPlanStatus,
        rejectSensitiveFields,
        // adr/0069: a video's storage keys and uploader never through `fields`
        restrictAdminVideoFields,
        auditMutations,
      ],
    },
    // adr/0044 Ek 2026-11-24: Cloudflare Turnstile at the risky gates, right after the
    // rate limits: a bot is turned away before anything works for it
    ...TURNSTILE_ROUTES,
    // adr/0094 Ek 2026-12-11: the staff app's sign-in, refresh and sign-out
    ...STAFF_APP_ROUTES,
    // `catalog.collections` off: collection writes and the Store API's collections are missing
    ...COLLECTION_GATES,
    // F3.1: handles are storefront slugs. Without `methods` this runs before
    // the core routes validate the body, so the handle it fills reaches them
    ...["/admin/products", "/admin/product-categories", "/admin/collections"].map((matcher) => ({
      matcher,
      middlewares: [slugHandles],
    })),
    // F2.5: reads that return personal data (names, contact details,
    // addresses) are recorded before the answer, or refused
    ...SENSITIVE_READS.map(([matcher, resourceType, list, safeFields]) => ({
      matcher,
      methods: ["GET" as const],
      middlewares: [auditSensitiveRead(resourceType, { list, safeFields: safeFields ?? [] })],
    })),
    {
      matcher: "/admin/audit-log",
      methods: ["GET"],
      middlewares: [
        requireUserActor,
        validateAndTransformQuery(AdminGetAuditLog, {}),
        auditSensitiveRead("audit_log", { list: true }),
      ],
    },
    // The viewer's filter (F12.5): names only, people only
    {
      matcher: "/admin/audit-log/resource-types",
      methods: ["GET"],
      middlewares: [requireUserActor],
    },
    // The Integrations page (F12.2): people only
    {
      matcher: "/admin/integrations/overview",
      methods: ["GET"],
      middlewares: [requireUserActor],
    },
    // F2.3: settings sections and flags, each body checked by its own schema
    // (adr/0012); people only, by role (adr/0040): robots.txt or a flag is
    // not a change for an integration key
    {
      matcher: "/admin/platform-settings/:section",
      methods: ["POST"],
      middlewares: [requireUserActor, validateSectionBody],
    },
    {
      matcher: "/admin/features/:key",
      methods: ["POST"],
      middlewares: [requireUserActor, validateAndTransformBody(AdminPostFeature)],
    },
    // F2.4: attribute templates and product values (adr/0013); global so
    // allowFields runs before the core route checks `fields`; the answer loses
    // the attributes the shop keeps to itself (T5), here and on a product's page
    {
      matcher: "/store/products",
      middlewares: [
        allowFields(
          ...STORE_ATTRIBUTE_FIELDS,
          ...STORE_BRAND_FIELDS,
          ...STORE_MEDIA_FIELDS,
          ...STORE_VIDEO_FIELDS,
          ...STORE_VARIANT_IMAGE_FIELDS,
          ...STORE_GIFT_PRODUCT_FIELDS
        ),
        hidePrivateAttributes,
        // adr/0069 §6, §12: the ready videos only, none while the flag is off
        storeProductVideos,
        // adr/0089: under `?locale=en` our brand and own texts are English or left out
        storeProductLanguage,
      ],
    },
    // F11.8: the product list's searches counted for the report and the advisor
    {
      matcher: "/store/products",
      methods: ["GET"],
      middlewares: [recordSearchTerms],
    },
    {
      matcher: "/admin/attribute-templates",
      methods: ["GET"],
      middlewares: [validateAndTransformQuery(AdminGetAttributeTemplates, {})],
    },
    {
      matcher: "/admin/attribute-templates",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostAttributeTemplate)],
    },
    {
      matcher: "/admin/attribute-templates/:id",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminUpdateAttributeTemplate)],
    },
    // adr/0013 Ek 2026-11-05: a text attribute with values turned into a single choice
    {
      matcher: "/admin/attribute-templates/:id/definitions/:definition_id/convert",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostConvertDefinition)],
    },
    {
      matcher: "/admin/products/:id/attributes",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostProductAttributes)],
    },
    // adr/0013 Ek 2026-11-05: the facts in products' descriptions, previewed
    {
      matcher: "/admin/description-facts/preview",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostDescriptionFactsPreview)],
    },
    // F3.10: what a bulk change would do, before the job applies it
    {
      matcher: "/admin/catalog/bulk-edit/preview",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostBulkEditPreview)],
    },
    // A new product's variant pictures, picked before it existed: tied within the create's workflow
    {
      matcher: "/admin/products",
      methods: ["POST"],
      additionalDataValidator: { variant_images: VariantImagesInput.optional() },
    },
    // A long description document is past Express's 100 kB default; its own bounds stay (adr/0055)
    {
      matcher: "/admin/products/:id/catalog",
      methods: ["POST"],
      bodyParser: { sizeLimit: "1mb" },
      // adr/0089: `?locale=en` writes the product's own texts in English
      middlewares: [
        validateBodyByLocale(
          "product_extension",
          validateAndTransformBody(AdminPostProductCatalog),
          AdminTranslateProduct
        ),
      ],
    },
    // A variant's stock tracking turned on (with its count) or off after it was made
    {
      matcher: "/admin/products/:id/stock-tracking",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostProductStockTracking)],
    },
    // S2: a draft's planned publish set (POST) or cancelled (DELETE)
    {
      matcher: "/admin/products/:id/publish-schedule",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostProductPublishSchedule)],
    },
    // F3.4, F3.5: a page's own SEO fields, redirects, the 404 log
    ...SEO_ROUTES,
    // F5: the shop's provider accounts (adr/0027)
    ...INTEGRATION_ROUTES,
    ...PAYMENT_ROUTES,
    // adr/0028: the payment test page, development only
    ...DEV_ROUTES,
    ...ORDER_REFUND_ROUTES,
    ...MARKETPLACE_ORDER_ROUTES,
    ...MARKETPLACE_PACKAGE_ROUTES,
    ...BANK_TRANSFER_ROUTES,
    ...CHARGEBACK_ROUTES,
    ...COMMUNICATION_ROUTES,
    ...LEGAL_ROUTES,
    ...SHIPPING_ROUTES,
    // F11.7: outgoing webhooks
    ...WEBHOOK_ROUTES,
    ...STAFF_ROUTES,
    ...STAFF_ACCOUNT_ROUTES,
    ...SUMMARY_EMAIL_ROUTES,
    // adr/0094 §4: a member's own push devices
    ...PUSH_DEVICE_ROUTES,
    ...REAUTH_ROUTES,
    // Locally with ADMIN_MFA=off: a login with a factor set up asks no code
    ...MFA_OFF_LOGIN_ROUTES,
    {
      matcher: "/admin/customers/:id/billing-profile/reveal",
      methods: ["POST"],
      middlewares: [validateAndTransformBody(AdminPostRevealTaxId)],
    },
    ...MESSAGING_ROUTES,
    // docs/27 M7: mailboxes on the shop's domain
    ...MAILBOX_ROUTES,
    // adr/0020: the bell and its page, read per staff member
    ...ALERT_ROUTES,
    ...SUPPORT_DESK_ROUTES,
    // adr/0061 Ek C9: the control plane's signed plan document push
    ...CONTROL_PLANE_ROUTES,
    // adr/0061 Ek "Destek erişimi": the platform's support sessions
    ...SUPPORT_ROUTES,
    // adr/0072 §3: BirFatura pulling the shop's orders and writing invoices back
    ...BIRFATURA_ROUTES,
    // adr/0061 Ek C14: Settings > Abonelik's reading
    ...PLAN_ROUTES,
    ...SAMPLE_CATALOG_ROUTES,
    ...ACCOUNT_ROUTES,
    // ADR-0068 Ek 2026-11-15 (2): a changed password ends every older sign-in on the Store
    ...SIGN_IN_EPOCH_ROUTES,
    // 2026-11-06: customers edited and guests added by staff, carts left behind
    ...CUSTOMER_ROUTES,
    // adr/0042 §4: orders from the old platform, read only
    ...LEGACY_ORDER_ROUTES,
    ...ABANDONED_CART_ROUTES,
    ...CUSTOMER_SEGMENT_ROUTES,
    // ADR-0068: wholesale levels, and the guards on Medusa's own group and price list routes
    ...WHOLESALE_ROUTES,
    // ADR-0068 §7: the signed-in wholesaler's own prices
    ...WHOLESALE_STORE_ROUTES,
    // adr/0086: the variants' own sale lists stay off the price lists screen and its writes
    ...VARIANT_SALE_ROUTES,
    // adr/0050: bulk e-mail and SMS, behind their flag
    ...CAMPAIGN_ROUTES,
    // adr/0080: storefront pop-ups, behind their flag
    ...POPUP_ROUTES,
    ...REVIEW_ROUTES,
    ...CONTACT_ROUTES,
    ...EMAIL_LINK_ROUTES,
    ...STOREFRONT_MENU_ROUTES,
    ...STOREFRONT_DESIGN_ROUTES,
    // adr/0053: maintenance mode's bypass link
    ...MAINTENANCE_ROUTES,
    ...MARKETING_ROUTES,
    ...GOOGLE_ROUTES,
    // adr/0092 (P2): the Trendyol category cache and mappings, behind their flag
    ...MARKETPLACE_ROUTES,
    ...EINVOICE_ROUTES,
    ...INVOICE_ROUTES,
    ...RETURN_ROUTES,
    ...CORE_RETURN_ROUTES,
    ...ORDER_EDIT_ROUTES,
    ...ORDER_NOTE_ROUTES,
    // adr/0051: payment links behind their flag; a link's cart locked; Medusa's draft orders closed
    ...PAYMENT_LINK_ROUTES,
    // F3.11: brands
    ...BRAND_ROUTES,
    // Ürünler > Koleksiyonlar: the panel's list, a collection's text, picture and visibility
    ...COLLECTION_ROUTES,
    // adr/0046 Ek 2026-11-04: category pictures, product cards' stock and quick add
    ...STOREFRONT_CARD_ROUTES,
    // adr/0056: site search's synonym groups
    ...SEARCH_ROUTES,
    // adr/0007 Ek 2026-11-04: the KDV rates
    ...VAT_ROUTES,
    // docs/24 C1: Medusa translations only in the storefront's languages
    ...TRANSLATION_ROUTES,
    ...CONTENT_ROUTES,
    // adr/0071: the AI core's services, suggestions and usage
    ...AI_ROUTES,
    // F3.9: product sheets
    ...CATALOG_SHEET_ROUTES,
    ...MIGRATION_ROUTES,
    ...FRAUD_ROUTES,
    // F3.7: warehouses
    ...STOCK_ROUTES,
    // F3.3: product images
    ...MEDIA_ROUTES,
    // adr/0069: product videos, behind their flag
    ...VIDEO_ROUTES,
    // F4.4/F4.6: promotion codes
    ...PROMOTION_ROUTES,
    // F4.3: price display
    ...PRICING_ROUTES,
    // F4.8: gift cards and store credit, behind their flag
    ...GIFT_CARD_ROUTES,
    // adr/0025 Ek 2026-11-03: selling gift cards (a line's recipient, a balance by code)
    ...GIFT_CARD_SALE_ROUTES,
    // adr/0052: product add-ons (a line's picks priced on the server)
    ...ADDON_ROUTES,
    // adr/0076: dated products' settings and departures, behind catalog.booking
    ...BOOKING_ROUTES,
    // adr/0076 D3: a departure's places in a cart, a dated product's departures for its page
    ...BOOKING_STORE_ROUTES,
    // docs/24 D1-6: the buyer's citizenship and residence on a foreign-currency service cart
    ...RESIDENCY_ROUTES,
    // docs/24 D2-5: a foreign-currency cart past the ETGB limits, warned
    ...EXPORT_LIMIT_ROUTES,
    // adr/0076 D7a: a departure of a dated order cancelled with its refund, a departure cancelled
    ...BOOKING_CANCEL_ROUTES,
    // adr/0076 D7b: a booking's voucher for its shopper, its code checked by staff
    ...BOOKING_VOUCHER_ROUTES,
    // docs/17: the home page's order numbers are for people (shop revenue)
    {
      matcher: "/admin/home/summary",
      methods: ["GET"],
      middlewares: [requireUserActor, validateAndTransformQuery(AdminGetHomeSummary, {})],
    },
    // The panel's read models and actions (adr/0022)
    ...PANEL_ROUTES,
    // The product list's filters, a product's copy and preview, the gift card list
    ...PRODUCT_BOARD_ROUTES,
    // F2.8: long tasks (adr/0014); starting one and fetching its result are
    // for people: results can hold personal data (the audit log export)
    {
      matcher: "/admin/async-jobs",
      methods: ["GET"],
      middlewares: [validateAndTransformQuery(AdminGetAsyncJobs, {})],
    },
    {
      matcher: "/admin/async-jobs",
      methods: ["POST"],
      middlewares: [requireUserActor, validateAndTransformBody(AdminPostAsyncJob)],
    },
    {
      matcher: "/admin/async-jobs/:id/result",
      methods: ["GET"],
      middlewares: [requireUserActor],
    },
    {
      matcher: "/admin/async-jobs/:id/cancel",
      methods: ["POST"],
      middlewares: [requireUserActor, validateAndTransformBody(AdminPostAsyncJobCancel)],
    },
    {
      matcher: "/admin/uploads/:id",
      methods: ["GET", "DELETE"],
      middlewares: [hideJobResultFiles],
    },
    {
      matcher: "/admin/uploads/presigned-urls",
      methods: ["POST"],
      middlewares: [closePresignedUploads],
    },
    // F2.9b: uploaded files checked by their bytes, after Medusa's multer
    // adr/0061 Ek C14: the package's storage limit, by the cleaned images' size; each
    // stored image a media record at once, so it counts and the nightly sweep sees it
    {
      matcher: "/admin/uploads",
      methods: ["POST"],
      middlewares: [uploadValidator, guardUploadStorage, registerUploads],
    },
    {
      matcher: "/store/tr-address/provinces",
      methods: ["GET"],
      middlewares: [validateAndTransformQuery(GetTrProvinces, {})],
    },
    {
      matcher: "/store/tr-address/districts",
      methods: ["GET"],
      middlewares: [validateAndTransformQuery(GetTrDistricts, {})],
    },
    {
      matcher: "/store/tr-address/neighborhoods",
      methods: ["GET"],
      middlewares: [validateAndTransformQuery(GetTrNeighborhoods, {})],
    },
    // F1.4: Turkish address checks on core routes; they run after Medusa's
    // own authentication and body validation for these routes.
    {
      matcher: "/store/customers/me/addresses",
      methods: ["POST"],
      middlewares: [refuseAddressText, validateTrAddresses([ROOT])],
    },
    {
      matcher: "/store/customers/me/addresses/:address_id",
      methods: ["POST"],
      middlewares: [refuseAddressText, validateTrAddresses([ROOT], existingCustomerAddress)],
    },
    {
      matcher: "/store/carts",
      methods: ["POST"],
      middlewares: [validateTrAddresses([...CART_ADDRESSES])],
    },
    // F1.5: billing profile; the explicit authenticate keeps the route
    // protected even if core matchers for /store/customers/me change.
    {
      matcher: "/store/customers/me/billing-profile",
      methods: ["GET"],
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    // F18 D8: the customer's own KVKK requests (adr/0041 §6)
    {
      matcher: "/store/customers/me/privacy-requests",
      methods: ["GET"],
      middlewares: [authenticate("customer", ["session", "bearer"])],
    },
    {
      matcher: "/store/customers/me/privacy-requests",
      methods: ["POST"],
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(StorePostPrivacyRequest),
      ],
    },
    {
      matcher: "/store/customers/me/billing-profile",
      methods: ["POST"],
      middlewares: [
        authenticate("customer", ["session", "bearer"]),
        validateAndTransformBody(StorePostBillingProfile),
      ],
    },
    {
      matcher: "/store/carts/:id",
      methods: ["POST"],
      middlewares: [validateTrAddresses([...CART_ADDRESSES], existingCartAddresses)],
    },
  ],
})

/** The sidebar's sections (src/components/layout/navigation.ts) and the settings pages. */
export const SECTIONS = [
  "/",
  "/orders",
  // Payment links (adr/0051): the list and the new-order form, or why they are closed
  "/payment-links",
  "/payment-links/new",
  "/customers",
  // Carts left before payment, and the reminders sent for them
  "/customers/abandoned-carts",
  "/products",
  "/categories",
  "/brands",
  "/collections",
  "/inventory",
  "/reviews",
  "/reviews/questions",
  "/customers/groups",
  // Wholesalers, their levels and orders (ADR-0068): the lists, or why they are closed while off
  "/wholesale",
  "/wholesale/tiers",
  "/wholesale/orders",
  "/customers/contact-messages",
  // Every alert of the bell, read and unread (adr/0020)
  "/notifications",
  "/promotions",
  "/promotions/price-lists",
  "/promotions/gift-cards",
  // Bulk e-mail and SMS (adr/0050): the list, or why it is closed while the flag is off
  "/bulk-messages",
  // The theme editor opens full screen, without the panel's menu (adr/0049); colour
  // swatches, trust badges and when a product card says "Az kaldı" are in it (adr/0049
  // Ek 2026-11-06)
  "/storefront/editor",
  // The storefront's preferences, a panel of the editor (the owner, 2026-11-16): the
  // contact form's page and the payment and shipping pages
  "/storefront/editor?open=preferences",
  // Ready-made and saved looks (adr/0064): the current one, the shop's, the gallery's
  "/storefront/looks",
  "/storefront/menus",
  "/content",
  // The media library: every picture the shop uploaded or brought in
  "/media",
  // The blog's categories, tags and authors (adr/0019 ek 2026-11-03)
  "/content?kind=category",
  "/content?kind=tag",
  "/content?kind=author",
  "/reports",
  "/reports/products",
  "/reports/categories",
  "/reports/daily",
  "/reports/finance",
  "/reports/stock",
  "/reports/search",
  "/reports/brands",
  "/reports/marketing",
  "/products/new",
  "/promotions/new",
  "/promotions/price-lists/new",
]
export const SETTINGS = [
  "/settings",
  "/settings/store",
  // The legal identity beside the ETBİS QR code
  "/settings/store?part=legal",
  // Maintenance mode and its bypass link (adr/0053)
  "/settings/maintenance",
  // Payment, carriers, invoicing, marketing and messaging services: each an extension's page
  // with its own form on Kurulum (2026-12-12)
  "/extensions",
  "/extensions/paytr?part=setup",
  "/extensions/iyzico?part=setup",
  "/extensions/bank_transfer?part=setup",
  "/extensions/cash_on_delivery?part=setup",
  "/extensions/installments",
  "/settings/shipping",
  "/extensions/aras?part=setup",
  "/extensions/yurtici?part=setup",
  "/extensions/surat?part=setup",
  "/extensions/ptt?part=setup",
  "/extensions/birfatura?part=setup",
  "/extensions/ai_credits",
  // Ayarlar > Yapay zekâ's parts (2026-12-12)
  "/extensions/ai_credits?part=setup",
  "/extensions/ai_assistant?part=setup",
  "/extensions/ai_writing?part=setup",
  "/settings/notifications",
  "/settings/notifications?part=sms",
  // The messages the shop sends its customers, and the staff's own alerts
  "/settings/notifications?part=templates",
  "/settings/notifications?part=staff",
  "/extensions/netgsm?part=setup",
  "/orders/chargebacks",
  "/orders/review",
  "/orders/returns",
  "/orders/invoices",
  "/settings/appearance",
  "/settings/shipping?part=options",
  "/settings/shipping?part=locations",
  // SEO's one home (the owner, 2026-11-23): the overview, the advisor, the audit, redirects,
  // site search's synonym groups (adr/0056) and the settings
  "/settings/seo",
  "/settings/seo?part=advisor",
  "/settings/seo?part=audit",
  "/settings/seo?part=redirects",
  "/settings/seo?part=site-search",
  "/settings/seo?part=addresses",
  "/settings/seo?part=pages",
  "/settings/seo?part=search",
  "/settings/attributes",
  // The audit log, and the long jobs as its tab (the owner, 2026-11-23)
  "/settings/audit",
  "/settings/audit?part=jobs",
  "/extensions/accounting_package?part=setup",
  "/settings/einvoice",
  "/settings/migration",
  "/settings/migration/new",
  "/settings/migration/addresses",
  // adr/0061 Ek C14: the package, limits and payment (a shop without a plan says so)
  "/settings/subscription",
  "/settings/api",
  "/extensions/product_feeds?part=setup",
  "/extensions/bulk_messages?part=setup",
  "/extensions/meta?part=setup",
  "/extensions/ga4?part=setup",
  // Opens on the member's own account (Hesabım); the team (members, invitations, two-step)
  // and the fraud rules beside
  "/settings/security",
  "/settings/security?part=team",
  "/settings/security?part=fraud",
  "/settings/legal",
  "/settings/legal/distance_sales",
]

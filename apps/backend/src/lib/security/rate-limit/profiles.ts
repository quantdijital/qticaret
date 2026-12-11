/**
 * Rate limit profiles (docs/04: login, registration, password reset,
 * checkout, installment queries, coupons, SMS, webhooks). Each profile has
 * up to two limits: per client IP (an IPv6 client by its /64), and per IP
 * and identity (an e-mail, a cart, a phone number). One address cannot spray
 * many accounts, nor guess one account quickly. Guessing a staff login from
 * many addresses at once (a botnet) meets the lockout per identity across
 * addresses and its notice (lib/staff/sign-in-lock.ts, @qticaret/server-kit
 * `sign-in-lock`; adr/0091 Ek 2026-12-02 §4.3, docs/04).
 */

import type { RateLimitProfile } from "@qticaret/server-kit"

// The profile shape is shared with the control plane (adr/0061, C3)
export type { Limit, RateLimitProfile } from "@qticaret/server-kit"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

export const RATE_LIMIT_PROFILES = {
  login: {
    name: "login",
    perIp: { max: 50, windowMs: 15 * MINUTE },
    perIdentity: { max: 10, windowMs: 15 * MINUTE },
  },
  register: { name: "register", perIp: { max: 10, windowMs: HOUR } },
  password_reset: {
    name: "password_reset",
    perIp: { max: 20, windowMs: HOUR },
    perIdentity: { max: 5, windowMs: HOUR },
  },
  token_refresh: { name: "token_refresh", perIp: { max: 60, windowMs: 15 * MINUTE } },
  auth_default: { name: "auth_default", perIp: { max: 120, windowMs: 15 * MINUTE } },
  store_default: { name: "store_default", perIp: { max: 600, windowMs: MINUTE } },
  // The storefront's server (adr/0046 §5) asks a few calls per page it makes,
  // for the shopper whose address it signed: counted per that address, in a
  // wider bucket than a client calling the API directly. Logins, checkout,
  // codes and the rest keep their own, unchanged profiles.
  storefront_default: { name: "storefront_default", perIp: { max: 3000, windowMs: MINUTE } },
  admin_default: { name: "admin_default", perIp: { max: 1200, windowMs: MINUTE } },
  // Wired by their phases (F4 coupons, F5/F6 checkout and installments,
  // F9 SMS, webhooks per provider)
  checkout: {
    name: "checkout",
    perIp: { max: 60, windowMs: MINUTE },
    perIdentity: { max: 20, windowMs: MINUTE },
    // The cart's own budget, however many addresses start or complete it
    perIdentityAnyIp: { max: 30, windowMs: 10 * MINUTE },
  },
  // adr/0076 Ek: holding a departure's places, apart from the checkout's
  // budget. Per address it is tighter (each hold keeps places from others
  // for its life); per cart a shopper may change dates and people freely
  booking: {
    name: "booking",
    perIp: { max: 30, windowMs: 10 * MINUTE },
    perIdentity: { max: 20, windowMs: MINUTE },
    perIdentityAnyIp: { max: 40, windowMs: 10 * MINUTE },
  },
  coupon: {
    name: "coupon",
    perIp: { max: 30, windowMs: 10 * MINUTE },
    perIdentity: { max: 10, windowMs: 10 * MINUTE },
    // The cart's own budget, however many addresses try codes on it
    perIdentityAnyIp: { max: 10, windowMs: 10 * MINUTE },
  },
  installment: { name: "installment", perIp: { max: 30, windowMs: MINUTE } },
  // adr/0025 Ek 2026-11-03: a gift card's balance by its code; each ask is a guess at a code
  gift_card_balance: { name: "gift_card_balance", perIp: { max: 10, windowMs: MINUTE } },
  // adr/0076 Ek D7b: staff checking a booking voucher's code at a departure; a group
  // boards in minutes, but codes are never tried in bulk (80 random bits besides)
  voucher_check: {
    name: "voucher_check",
    perIp: { max: 120, windowMs: 10 * MINUTE },
    perIdentity: { max: 60, windowMs: 10 * MINUTE },
  },
  // F18 D4: a listing's filtered page reads its whole listing once a cache
  // window; per the shopper's address, signed by the storefront or not
  listing: { name: "listing", perIp: { max: 120, windowMs: MINUTE } },
  // A storefront page's card facts (adr/0046 Ek 2026-11-04); a date search's read the
  // departures in its dates (adr/0077 §4). A page asks once a listing, once a home rail
  card_facts: { name: "card_facts", perIp: { max: 240, windowMs: MINUTE } },
  // The cart's shipping before an address (WooCommerce parity, 2026-11-26): the cart page and
  // the header's drawer ask once a page view with a cart; reads only, no carrier is called
  shipping_estimate: { name: "shipping_estimate", perIp: { max: 240, windowMs: MINUTE } },
  // docs/24 D2-5: a foreign-currency cart's ETGB limit check, once a cart or checkout page
  // view; reads only (a sum and two stored rates)
  export_limit: { name: "export_limit", perIp: { max: 240, windowMs: MINUTE } },
  // S3: a product page's linked products and a cart's cross-sells, once a page view
  linked_products: { name: "linked_products", perIp: { max: 240, windowMs: MINUTE } },
  // A month's departure calendar (adr/0077 §6): asked as a shopper opens the date
  // picker or turns a month; each answer is kept a minute, a miss reads the month
  departure_calendar: { name: "departure_calendar", perIp: { max: 60, windowMs: MINUTE } },
  // A listing asked with dates (adr/0077 §5 Ek): beside `listing`, its own budget, for
  // a miss prices up to 1000 products over their departures; each answer is kept 30 s
  dated_listing: { name: "dated_listing", perIp: { max: 60, windowMs: MINUTE } },
  // Upcoming departures (adr/0077 §10): a home page's section asks once a page view;
  // each answer is kept 30 seconds, a miss reads the nearest departures
  upcoming_departures: { name: "upcoming_departures", perIp: { max: 60, windowMs: MINUTE } },
  // The header's live search (2026-11-05): a read as the shopper types, after a
  // pause; the storefront keeps each answer a minute, so a word asked again is free
  search_suggest: { name: "search_suggest", perIp: { max: 240, windowMs: MINUTE } },
  // F10.6 (adr/0037 §4): a customer writing reviews; per IP and per customer
  review_write: {
    name: "review_write",
    perIp: { max: 20, windowMs: HOUR },
    perIdentity: { max: 10, windowMs: HOUR },
  },
  // A review's photos (adr/0037 §4 Ek 2026-11-04): three a review, a few tries over
  review_photo: {
    name: "review_photo",
    perIp: { max: 30, windowMs: HOUR },
    perIdentity: { max: 20, windowMs: HOUR },
  },
  // F10.5 (adr/0037 §4): a stock alert may mail a confirmation; per IP and per address
  stock_alert: {
    name: "stock_alert",
    perIp: { max: 10, windowMs: 15 * MINUTE },
    perIdentity: { max: 5, windowMs: HOUR },
  },
  // adr/0071 §8: staff asking the AI core for a text suggestion; each is a call to a
  // service at the shop's cost, beside the daily ceiling and the monthly limit
  ai_text: {
    name: "ai_text",
    perIp: { max: 30, windowMs: 10 * MINUTE },
    perIdentityAnyIp: { max: 20, windowMs: 10 * MINUTE },
  },
  // adr/0074 §2 "Dene" (#247 D1): one try is two text calls and a correction each at
  // most, so a budget of its own: five tries a staff member, wherever they are
  ai_preview: {
    name: "ai_preview",
    perIp: { max: 10, windowMs: 10 * MINUTE },
    perIdentityAnyIp: { max: 5, windowMs: 10 * MINUTE },
  },
  // adr/0079 §8: the panel assistant's turns, ten a minute a staff member wherever they
  // are (a turn is up to four model calls, each under the day's own ceiling too)
  ai_assistant: {
    name: "ai_assistant",
    perIp: { max: 30, windowMs: MINUTE },
    perIdentityAnyIp: { max: 10, windowMs: MINUTE },
  },
  // adr/0093 Ek 2026-12-04: a click on a chat action's card (approve, cancel, undo); no model
  // call, but each approve writes to the shop
  ai_action: {
    name: "ai_action",
    perIp: { max: 60, windowMs: MINUTE },
    perIdentityAnyIp: { max: 20, windowMs: MINUTE },
  },
  // adr/0093 Ek 2026-12-06: "Mağaza notları" written (at most 30 notes): no model call
  ai_note: {
    name: "ai_note",
    perIp: { max: 120, windowMs: 10 * MINUTE },
    perIdentityAnyIp: { max: 60, windowMs: 10 * MINUTE },
  },
  // adr/0085 K11: a request to buy AI credits, read by the platform's staff: a few an hour
  ai_credit_order: {
    name: "ai_credit_order",
    perIdentityAnyIp: { max: 5, windowMs: HOUR },
  },
  // adr/0061 Ek "Destek talepleri": a request or an answer to the platform's support, per user
  support_desk_write: {
    name: "support_desk_write",
    perIdentityAnyIp: { max: 60, windowMs: HOUR },
  },
  // 2026-12-01: an image for a support message (5 MB each, re-encoded upstream), per user
  support_desk_upload: {
    name: "support_desk_upload",
    perIdentityAnyIp: { max: 60, windowMs: HOUR },
  },
  // adr/0071 §8: image and video work, dearer and slower than text: narrower
  ai_media: {
    name: "ai_media",
    perIp: { max: 10, windowMs: 10 * MINUTE },
    perIdentityAnyIp: { max: 10, windowMs: 10 * MINUTE },
  },
  // adr/0077 §7: a shopper's sentence read by the shop's AI service, each a call at the
  // shop's cost through a public route: five a minute and thirty a day per address, beside
  // the shop's own daily ceiling (AI_STORE_SEARCH_DAILY_LIMIT) and the day's cache
  ai_store_search: { name: "ai_store_search", perIp: { max: 5, windowMs: MINUTE } },
  ai_store_search_daily: {
    name: "ai_store_search_daily",
    perIp: { max: 30, windowMs: 24 * HOUR },
  },
  // The media library bringing in an image by its address: each is a fetch from the internet
  media_import: { name: "media_import", perIp: { max: 60, windowMs: 10 * MINUTE } },
  // M1: a bulk delete reads every place a picture may be shown, each time
  media_cleanup: { name: "media_cleanup", perIp: { max: 30, windowMs: 10 * MINUTE } },
  // A product video's upload (adr/0069 §3): up to 50 MB and an ffprobe run each; per
  // address and per staff member wherever they are
  media_video: {
    name: "media_video",
    perIp: { max: 10, windowMs: 10 * MINUTE },
    perIdentityAnyIp: { max: 10, windowMs: 10 * MINUTE },
  },
  // F10.8 (adr/0038 §3): Google, Meta and the like fetching a feed; a guess finds nothing
  feed: { name: "feed", perIp: { max: 60, windowMs: 15 * MINUTE } },
  // F10.7 (adr/0038 §1): a cart reminder's link back to the cart; a guess finds nothing
  cart_return: { name: "cart_return", perIp: { max: 30, windowMs: 15 * MINUTE } },
  // F10.1 (adr/0037 §2): "find my order" mails the order's link; per IP and per address
  order_lookup: {
    name: "order_lookup",
    perIp: { max: 10, windowMs: 15 * MINUTE },
    perIdentity: { max: 3, windowMs: HOUR },
  },
  // F18 D10 (adr/0047): the contact form; per address and per sender's e-mail
  contact_message: {
    name: "contact_message",
    perIp: { max: 10, windowMs: HOUR },
    perIdentity: { max: 5, windowMs: HOUR },
  },
  // adr/0076 Ek 2026-11-23: a booking request's phone counted on its own,
  // beside the contact form's profile (which counts its address)
  booking_request_phone: {
    name: "booking_request_phone",
    perIdentity: { max: 5, windowMs: HOUR },
  },
  // F18: the newsletter box mails a confirmation; per address and per e-mail
  newsletter: {
    name: "newsletter",
    perIp: { max: 10, windowMs: HOUR },
    perIdentity: { max: 3, windowMs: HOUR },
  },
  // adr/0080 §7: a pop-up's counters; a page view sends two or three at most (one
  // pop-up a page view): twenty a minute is a brisk shopper, not a script
  popup_event: { name: "popup_event", perIp: { max: 20, windowMs: MINUTE } },
  // F18: a draft's signed preview link; a guess finds nothing
  content_preview: { name: "content_preview", perIp: { max: 60, windowMs: 15 * MINUTE } },
  // adr/0065: the theme editor's live preview reads the draft after every save (a
  // redraw a second at most); a guessed token finds nothing
  layout_session: { name: "layout_session", perIp: { max: 120, windowMs: MINUTE } },
  // adr/0065: opening the theme editor's live preview; per staff member
  layout_session_open: {
    name: "layout_session_open",
    perIdentityAnyIp: { max: 60, windowMs: HOUR },
  },
  // adr/0064 Ek 2026-11-17: saving, renaming and removing saved looks; per staff member
  storefront_design_write: {
    name: "storefront_design_write",
    perIdentityAnyIp: { max: 60, windowMs: HOUR },
  },
  // adr/0064: a saved look's preview link; the gallery asks one per card shown, again
  // within the hour; per staff member
  storefront_design_preview: {
    name: "storefront_design_preview",
    perIdentityAnyIp: { max: 600, windowMs: HOUR },
  },
  // adr/0064: the storefront reading a saved look through its link (a card's picture,
  // its pages in a tab); a guessed token finds nothing
  design_preview: { name: "design_preview", perIp: { max: 120, windowMs: MINUTE } },
  // adr/0064: a look applied to the draft (each keeps the draft first and checks the design)
  storefront_design_apply: {
    name: "storefront_design_apply",
    perIdentityAnyIp: { max: 20, windowMs: HOUR },
  },
  // adr/0064 Ek 2026-11-17: the draft discarded or a revision restored (each keeps
  // the draft first as an automatic save); per staff member, an editor's routine
  storefront_draft_replace: {
    name: "storefront_draft_replace",
    perIdentityAnyIp: { max: 60, windowMs: HOUR },
  },
  // adr/0053: the storefront checking a visitor's maintenance bypass (it keeps
  // the answer a minute); per the visitor's address, a guess finds nothing
  maintenance_bypass: { name: "maintenance_bypass", perIp: { max: 60, windowMs: MINUTE } },
  // F14.5: a moved customer's claim key, guessed at nowhere: a few tries an hour
  migration_claim: {
    name: "migration_claim",
    perIp: { max: 10, windowMs: 15 * MINUTE },
    perIdentity: { max: 5, windowMs: HOUR },
  },
  // F7.13: a shopper cancelling an order; each may ask a provider for a refund
  order_cancel: {
    name: "order_cancel",
    perIp: { max: 20, windowMs: 10 * MINUTE },
    perIdentity: { max: 5, windowMs: 10 * MINUTE },
  },
  // F7.9: a shopper asking to return lines of an order; a budget of its own
  return_request: {
    name: "return_request",
    perIp: { max: 20, windowMs: 10 * MINUTE },
    perIdentity: { max: 5, windowMs: 10 * MINUTE },
  },
  // F7.7: shipping picked orders at once, each asking a carrier for a label
  bulk_ship: {
    name: "bulk_ship",
    perIp: { max: 10, windowMs: MINUTE },
    perIdentityAnyIp: { max: 30, windowMs: 10 * MINUTE },
  },
  // F6: a checkout page's ways to pay; each may run the providers' health check
  payment_methods: { name: "payment_methods", perIp: { max: 60, windowMs: MINUTE } },
  sms: {
    name: "sms",
    perIp: { max: 10, windowMs: HOUR },
    perIdentity: { max: 3, windowMs: 10 * MINUTE },
  },
  webhook: { name: "webhook", perIp: { max: 600, windowMs: MINUTE } },
  // adr/0072 §3: BirFatura pulling the shop's orders (buyers' details): per address,
  // before the token is looked at
  einvoice_pull: { name: "einvoice_pull", perIp: { max: 60, windowMs: MINUTE } },
  // adr/0072 §3: the shop's own budget from any address (one identity), counted after
  // the token only: calls without it never use up BirFatura's
  einvoice_pull_shop: {
    name: "einvoice_pull_shop",
    perIdentityAnyIp: { max: 120, windowMs: MINUTE },
  },
  // adr/0072 §3: wrong BirFatura tokens, counted apart and only when wrong; past
  // this an address is refused before its token is looked at, right or not
  einvoice_pull_auth: { name: "einvoice_pull_auth", perIp: { max: 10, windowMs: MINUTE } },
  // adr/0061 Ek C9: the control plane's plan document pushes; a handful a day per shop
  control_plane_push: { name: "control_plane_push", perIp: { max: 60, windowMs: MINUTE } },
  // F5 V9: a shopper's browser back from a hosted form (iyzico), once per payment
  payment_return: {
    name: "payment_return",
    perIp: { max: 20, windowMs: MINUTE },
    perIdentityAnyIp: { max: 10, windowMs: 10 * MINUTE },
  },
  // F3.5: the storefront's 404 reports; beyond this a flood is not worth counting
  seo_report: { name: "seo_report", perIp: { max: 30, windowMs: MINUTE } },
  // F11.6: a secret API key's calls, wherever it calls from (adr/0039 §6)
  api_key: {
    name: "api_key",
    perIp: { max: 1200, windowMs: MINUTE },
    perIdentityAnyIp: { max: 600, windowMs: MINUTE },
  },
  // A staff member's own password tried (a password or an address change; the
  // owner, 2026-11-06): per member from any address, apart from sign-ins' budget.
  // Wrong ones also count in the step-up's tally (thirty a day, api/http/reauth.ts)
  own_password: {
    name: "own_password",
    perIp: { max: 30, windowMs: 15 * MINUTE },
    perIdentityAnyIp: { max: 10, windowMs: 15 * MINUTE },
  },
  // adr/0094 Ek 2026-12-11 §3: the staff app's refreshes per session (one each quarter
  // hour, a few retries) and address: the session id is no secret, and a count of its own
  // from any address would let whoever saw it lock the app out (PR #735 review D3). Its
  // sign-ins per member, from any address
  staff_app_refresh: {
    name: "staff_app_refresh",
    perIdentity: { max: 20, windowMs: 15 * MINUTE },
  },
  staff_app_session: {
    name: "staff_app_session",
    perIdentityAnyIp: { max: 10, windowMs: HOUR },
  },
  // adr/0094 Ek 2026-12-11b: the one-step sign-in. The control plane's signed asks all come
  // from its address (the shop's lockout counts per login address behind it); the app's
  // handoff redemptions, one per sign-in, per address
  control_plane_app_sign_in: {
    name: "control_plane_app_sign_in",
    perIp: { max: 300, windowMs: MINUTE },
  },
  staff_app_handoff: { name: "staff_app_handoff", perIp: { max: 30, windowMs: 15 * MINUTE } },
  // Personal data shown in full (a customer's tax id, a traveler's ID number): per
  // member from any address; the step-up window lets them through, this bounds how
  // many a stolen session could read (adr/0040 Ek 2026-12-07, review L4)
  pii_reveal: {
    name: "pii_reveal",
    perIdentityAnyIp: { max: 20, windowMs: 15 * MINUTE },
  },
  // A new sign-in address asked for: each mails a stranger's inbox in the shop's name
  staff_email_request: {
    name: "staff_email_request",
    perIdentityAnyIp: { max: 5, windowMs: 24 * HOUR },
  },
  // A sample summary e-mail to oneself: each reads the shop's numbers and sends a mail
  summary_sample: {
    name: "summary_sample",
    perIdentityAnyIp: { max: 3, windowMs: 15 * MINUTE },
  },
  // A test push to one's own device: a call to a push service and a buzz on a phone each
  push_test: {
    name: "push_test",
    perIdentityAnyIp: { max: 5, windowMs: 15 * MINUTE },
  },
  // The link to a new address confirmed, by the member signed in
  staff_email_confirm: {
    name: "staff_email_confirm",
    perIp: { max: 30, windowMs: 15 * MINUTE },
    perIdentityAnyIp: { max: 10, windowMs: 15 * MINUTE },
  },
  // ADR-0068 §7: a wholesaler's own prices, asked by the storefront's server for each
  // page's cards (a hundred variants a call); per customer from any address too
  wholesale_prices: {
    name: "wholesale_prices",
    perIp: { max: 600, windowMs: MINUTE },
    perIdentityAnyIp: { max: 600, windowMs: MINUTE },
  },
  // F5 (adr/0027): saving or testing a provider account calls the provider
  // and per staff member from any address: not an oracle for other people's details
  provider_check: {
    name: "provider_check",
    perIp: { max: 20, windowMs: MINUTE },
    perIdentityAnyIp: { max: 60, windowMs: HOUR },
  },
} as const satisfies Record<string, RateLimitProfile>

export type RateLimitProfileName = keyof typeof RATE_LIMIT_PROFILES

// Shared with the control plane (adr/0061, C3)
export { perIpScale } from "@qticaret/server-kit"

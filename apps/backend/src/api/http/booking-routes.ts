import { validateAndTransformBody, validateAndTransformQuery } from "@medusajs/framework/http"
import { CATALOG_BOOKING } from "../../modules/platform-settings/features"
import {
  AdminGetBookingSlots,
  AdminPostBookable,
  AdminPostBookingSlot,
  AdminPostBookingSlots,
} from "../admin/booking-slots/validators"
import {
  AdminPostTravelerErase,
  AdminPostTravelerSearch,
} from "../admin/booking-travelers/validators"
import { AdminPostRevealTaxId } from "../admin/customers/[id]/billing-profile/reveal/validators"
import { Program } from "../../lib/booking/program"
import { validateBodyByLocale } from "./translation-body"
import { AdminTranslateProgram } from "./translation-validators-listing"
import { piiReveals } from "./pii-reveal-limit"
import { requireReauth } from "./reauth"
import { requireFeature } from "./require-feature"

/**
 * Dated products' settings and departures (adr/0076 §3), behind
 * `catalog.booking`: off, every route answers as if it did not exist,
 * but a traveler's KVKK request (search and erase), which stays open.
 * Writes are the product editors' (owner and admin, the staff rules'
 * default); reads every role's.
 */
export const BOOKING_ROUTES = [
  {
    matcher: "/admin/products/:id/bookable",
    methods: ["GET" as const],
    middlewares: [requireFeature(CATALOG_BOOKING)],
  },
  {
    matcher: "/admin/products/:id/bookable",
    methods: ["POST" as const],
    middlewares: [requireFeature(CATALOG_BOOKING), validateAndTransformBody(AdminPostBookable)],
  },
  {
    // adr/0078: a dated product's program, read and written whole as its settings
    matcher: "/admin/products/:id/program",
    methods: ["GET" as const],
    middlewares: [requireFeature(CATALOG_BOOKING)],
  },
  {
    // Thirty steps of short rich text fit well within this
    matcher: "/admin/products/:id/program",
    methods: ["POST" as const],
    bodyParser: { sizeLimit: "512kb" },
    // adr/0089: `?locale=en` writes the steps' texts in English
    middlewares: [
      requireFeature(CATALOG_BOOKING),
      validateBodyByLocale("bookable", validateAndTransformBody(Program), AdminTranslateProgram),
    ],
  },
  {
    matcher: "/admin/products/:id/booking-slots",
    methods: ["GET" as const],
    middlewares: [
      requireFeature(CATALOG_BOOKING),
      validateAndTransformQuery(AdminGetBookingSlots, {}),
    ],
  },
  {
    matcher: "/admin/products/:id/booking-slots",
    methods: ["POST" as const],
    middlewares: [requireFeature(CATALOG_BOOKING), validateAndTransformBody(AdminPostBookingSlots)],
  },
  {
    matcher: "/admin/booking-slots/:id",
    methods: ["POST" as const],
    middlewares: [requireFeature(CATALOG_BOOKING), validateAndTransformBody(AdminPostBookingSlot)],
  },
  {
    // Every role that reads orders (adr/0040): travelers' names, birth dates and nationalities
    // with the number masked (adr/0076 §7); a sensitive read, each one audited
    matcher: "/admin/booking-slots/:id/bookings",
    methods: ["GET" as const],
    middlewares: [requireFeature(CATALOG_BOOKING)],
  },
  {
    // A traveler's full ID number (adr/0076 §7): owner and admin by the role table (a
    // POST), proved again, recorded by the route before it answers
    matcher: "/admin/booking-travelers/:id/reveal",
    methods: ["POST" as const],
    middlewares: [
      requireFeature(CATALOG_BOOKING),
      requireReauth(),
      piiReveals,
      validateAndTransformBody(AdminPostRevealTaxId),
    ],
  },
  {
    // A traveler's own KVKK request (adr/0076 Ek D6b): their rows found by name, birth date
    // or number; owner and admin by the role table (a POST), recorded by the route first.
    // Not behind the flag (review O2): rows entered while it was on outlive it, and a
    // person's right to them does not end when the shop stops selling dated products
    matcher: "/admin/booking-travelers/search",
    methods: ["POST" as const],
    middlewares: [validateAndTransformBody(AdminPostTravelerSearch)],
  },
  {
    // The rows found deleted for good: owner and admin, proved again; flag or not
    matcher: "/admin/booking-travelers/erase",
    methods: ["POST" as const],
    middlewares: [requireReauth(), validateAndTransformBody(AdminPostTravelerErase)],
  },
]

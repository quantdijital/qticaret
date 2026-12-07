import type { AuthenticatedMedusaRequest, MedusaRequest } from "@medusajs/framework/http"
import { RATE_LIMIT_PROFILES } from "../../lib/security/rate-limit"
import { rateLimit } from "./rate-limit"

const memberOf = (req: MedusaRequest) =>
  (req as Partial<AuthenticatedMedusaRequest>).auth_context?.actor_id

/**
 * Full personal data shown (a customer's tax id, a traveler's ID number):
 * twenty a quarter hour per staff member from any address (security
 * review 2026-12-07 L4). The step-up window lets these through without a
 * new proof; this bounds what a stolen session could read in it.
 */
export const piiReveals = rateLimit(() => RATE_LIMIT_PROFILES.pii_reveal, { identity: memberOf })

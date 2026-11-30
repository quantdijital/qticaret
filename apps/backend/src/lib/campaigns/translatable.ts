import { ConflictError, ValidationError } from "../errors"

/**
 * A campaign worth translating (docs/27 M3): an e-mail one, still a draft.
 * A scheduled, sending or sent campaign is not edited, so no AI credit is
 * spent on its text (`campaigns.locked`, as its save answers).
 */
export function assertTranslatable(campaign: { channel: string; status: string }): void {
  if (campaign.channel !== "email") {
    throw new ValidationError("campaigns.translation_email_only", { field: "id" })
  }
  if (campaign.status !== "draft") {
    throw new ConflictError("campaigns.locked")
  }
}

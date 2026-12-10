import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import type { StaffAiCreditsVars } from "../../../lib/messaging/templates/staff-ai-credits"
import type { Loaded } from "./types"

const COUNT = /^\d{1,10}$/

/**
 * The low-credit warning to one owner ("Kredi azalınca haber ver"): the
 * owner's own login address; the level and the counts come with it and
 * are held to their shapes.
 */
export async function loadStaffAiCredits(
  container: Pick<MedusaContainer, "resolve">,
  userId: string,
  extra: Readonly<Record<string, string>>
): Promise<Loaded<StaffAiCreditsVars> | null> {
  const level = extra["level"]
  const left = extra["left"] ?? ""
  const threshold = extra["threshold"] ?? ""
  if ((level !== "low" && level !== "empty") || !COUNT.test(left) || !COUNT.test(threshold)) {
    return null
  }
  const [user] = await container
    .resolve(Modules.USER)
    .listUsers({ id: userId }, { select: ["email"], take: 1 })
  return user?.email
    ? {
        vars: { level, left, threshold },
        recipients: { email: user.email },
        receiverId: null,
        resourceType: "user",
      }
    : null
}

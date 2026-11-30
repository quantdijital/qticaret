import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { SUPPORT_SUBJECT_MAX, supportLine } from "@qticaret/types/control-plane"
import type { StaffSupportReplyVars } from "../../../lib/messaging/templates/staff-support-reply"
import type { Loaded } from "./types"

// What the reply check hands over: the request's number and its subject (the contract's line)
const NUMBER = /^\d{1,10}$/
const SUBJECT = supportLine(SUPPORT_SUBJECT_MAX)

/**
 * A support answer's notice to one owner (adr/0061 Ek "Destek talepleri"):
 * the owner's own login address; the request's number and subject come
 * with it.
 */
export async function loadStaffSupportReply(
  container: Pick<MedusaContainer, "resolve">,
  userId: string,
  extra: Readonly<Record<string, string>>
): Promise<Loaded<StaffSupportReplyVars> | null> {
  const number = extra["number"] ?? ""
  const subject = extra["subject"] ?? ""
  if (!NUMBER.test(number) || !SUBJECT.safeParse(subject).success) {
    return null
  }
  const [user] = await container
    .resolve(Modules.USER)
    .listUsers({ id: userId }, { select: ["email"], take: 1 })
  return user?.email
    ? {
        vars: { number, subject },
        recipients: { email: user.email },
        receiverId: null,
        resourceType: "user",
      }
    : null
}

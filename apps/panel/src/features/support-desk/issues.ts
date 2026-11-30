import { SUPPORT_BODY_MAX, SUPPORT_SUBJECT_MAX } from "@qticaret/types/control-plane"
import type { SupportCategory } from "./api"

/** What is missing or too long, field by field; null when it may be sent. */
export function newRequestIssues(input: {
  subject: string
  category: SupportCategory | ""
  body: string
}) {
  const subject = input.subject.trim()
  const body = input.body.trim()
  const issues = {
    subject: subject === "" ? "required" : subject.length > SUPPORT_SUBJECT_MAX ? "tooLong" : null,
    category: input.category === "" ? "required" : null,
    body: body === "" ? "required" : body.length > SUPPORT_BODY_MAX ? "tooLong" : null,
  } as const
  return issues.subject || issues.category || issues.body ? issues : null
}

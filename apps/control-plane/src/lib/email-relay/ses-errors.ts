/**
 * Did SES refuse a send for certain (docs/27 M2)? Only then may the relay
 * give the claim and the credit back: a timeout, a 5xx, a dropped socket or
 * an answer with no message id may hide a message SES took, and giving
 * those back would pay for (and let the shop's retry send) a second e-mail.
 *
 * Certain: SES answered with a 4xx (`MessageRejected`,
 * `MailFromDomainNotVerifiedException`, `AccountSuspendedException`,
 * `SendingPausedException`, `BadRequestException`, `NotFoundException`,
 * `LimitExceededException`, `TooManyRequestsException`: the client faults
 * `SendEmailCommand` throws in `@aws-sdk/client-sesv2`) on its only
 * attempt. A call the SDK tried twice is never certain: its first attempt
 * may have reached SES. An error with no HTTP status is judged by its name
 * (the fake SES's errors carry a name only).
 */
const SES_SEND_REFUSALS: ReadonlySet<string> = new Set([
  "MessageRejected",
  "MailFromDomainNotVerifiedException",
  "AccountSuspendedException",
  "SendingPausedException",
  "BadRequestException",
  "NotFoundException",
  "LimitExceededException",
  "TooManyRequestsException",
])

interface AwsMetadata {
  httpStatusCode?: number
  attempts?: number
}

export function sesRefusedForCertain(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }
  const metadata = (error as { $metadata?: AwsMetadata }).$metadata
  if ((metadata?.attempts ?? 1) > 1) {
    return false
  }
  const status = metadata?.httpStatusCode
  if (typeof status === "number") {
    return status >= 400 && status < 500
  }
  return SES_SEND_REFUSALS.has(error.name)
}

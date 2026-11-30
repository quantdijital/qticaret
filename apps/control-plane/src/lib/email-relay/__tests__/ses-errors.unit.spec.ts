import { sesRefusedForCertain } from "../ses-errors"

const awsError = (name: string, metadata?: { httpStatusCode?: number; attempts?: number }) =>
  Object.assign(new Error("ses said no"), { name }, metadata ? { $metadata: metadata } : {})

describe("sesRefusedForCertain (docs/27 M2)", () => {
  it.each([
    "MessageRejected",
    "MailFromDomainNotVerifiedException",
    "AccountSuspendedException",
    "SendingPausedException",
    "BadRequestException",
    "TooManyRequestsException",
  ])("takes %s on a 4xx as a refusal", (name) => {
    expect(sesRefusedForCertain(awsError(name, { httpStatusCode: 400, attempts: 1 }))).toBe(true)
  })

  it("takes a known refusal's name when there is no status", () => {
    expect(sesRefusedForCertain(awsError("MessageRejected"))).toBe(true)
  })

  it.each([
    ["a 5xx", awsError("InternalServiceErrorException", { httpStatusCode: 500, attempts: 1 })],
    ["a timeout", awsError("TimeoutError")],
    ["an abort", awsError("AbortError")],
    ["a dropped socket", Object.assign(new Error("socket hang up"), { code: "ECONNRESET" })],
    ["no message id", new Error("ses: no message id")],
    ["a 4xx after a retry", awsError("MessageRejected", { httpStatusCode: 400, attempts: 2 })],
    ["a 5xx named like a refusal", awsError("MessageRejected", { httpStatusCode: 503 })],
    ["not an error", "boom"],
  ])("never takes %s as a refusal", (_, error) => {
    expect(sesRefusedForCertain(error)).toBe(false)
  })
})

import { RetryableError, ValidationError } from "../../../lib/errors"
import { logger } from "../../../lib/logging"
import { streamedErrorOf } from "../error-handler"
import { fakeRequest } from "./fakes"

// The chat's streamed turn sends its error as an event (adr/0093 Ek 2026-12-03)
describe("streamedErrorOf", () => {
  beforeEach(() => {
    jest.spyOn(logger, "info").mockImplementation(() => undefined)
    jest.spyOn(logger, "error").mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it("carries the wait the plain route would send as Retry-After", () => {
    const req = fakeRequest({ path: "/admin/ai/chat/turns/stream", requestId: "req-12345678" })
    expect(
      streamedErrorOf(new RetryableError(undefined, { retryAfterMs: 1500 }), req, "req-12345678")
    ).toMatchObject({ http_status: 503, retry_after: 2, request_id: "req-12345678" })
  })

  it("has no wait when the error gives none", () => {
    const req = fakeRequest({ path: "/admin/ai/chat/turns/stream", requestId: "req-12345678" })
    const body = streamedErrorOf(new ValidationError("errors.invalid_data"), req, "req-12345678")
    expect(body).toMatchObject({ http_status: 400 })
    expect(body).not.toHaveProperty("retry_after")
  })
})

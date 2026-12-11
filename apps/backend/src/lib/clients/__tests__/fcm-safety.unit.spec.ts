import { forgetProcessCaches } from "../../cache/process-caches"
import { logger } from "../../logging"
import { FCM_TOKEN } from "../../staff-push/__tests__/fcm-fixtures"
import { sendFcm } from "../fcm"
import { ACCOUNT, PAYLOAD, SENT, UNSENT, fcmError, json, minted } from "./fcm-helpers"

/** Security review of the FCM client (PR #738): L1 back-off, I1 redirects. */

let fetchMock: jest.SpyInstance
beforeEach(() => {
  forgetProcessCaches()
  fetchMock = jest.spyOn(global, "fetch")
  jest.spyOn(logger, "warn").mockImplementation(() => undefined)
})
afterEach(() => {
  jest.restoreAllMocks()
})

describe("sendFcm asks to wait (L1)", () => {
  it("backs off on 429 and on Retry-After, never counting it against the device", async () => {
    fetchMock
      .mockResolvedValueOnce(minted())
      .mockResolvedValueOnce(fcmError(429, "RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED"))
      .mockResolvedValueOnce(
        fcmError(503, "UNAVAILABLE", "UNAVAILABLE", undefined, { "retry-after": "30" })
      )
      .mockResolvedValueOnce(fcmError(500, "INTERNAL", "INTERNAL"))
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual({
      outcome: "unsent",
      backOff: true,
    })
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual({
      outcome: "unsent",
      backOff: true,
    })
    // No Retry-After: nothing to wait for
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(UNSENT)
  })
})

describe("sendFcm refuses redirects (I1)", () => {
  it("asks fetch to fail on a redirect, at the token endpoint and at FCM", async () => {
    fetchMock
      .mockResolvedValueOnce(minted())
      .mockResolvedValueOnce(json(200, { name: "projects/x/messages/1" }))
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(SENT)
    for (const call of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(call[1].redirect).toBe("error")
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

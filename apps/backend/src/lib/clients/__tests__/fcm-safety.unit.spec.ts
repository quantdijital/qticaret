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

/** An answer that never ends: counts the chunks read before it is let go. */
function endless(status: number) {
  let pulled = 0
  const chunk = new TextEncoder().encode(`{"error":"${"x".repeat(1022)}`)
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulled += 1
      controller.enqueue(chunk)
    },
  })
  return {
    response: new Response(body, { status, headers: { "content-type": "application/json" } }),
    pulled: () => pulled,
  }
}

describe("sendFcm reads a bounded answer (I2)", () => {
  it("stops reading FCM's error answer past its limit", async () => {
    const answer = endless(500)
    fetchMock.mockResolvedValueOnce(minted()).mockResolvedValueOnce(answer.response)
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(UNSENT)
    // About 8 KB in 1 KB chunks, never the endless rest
    expect(answer.pulled()).toBeLessThan(20)
  })

  it("stops reading the token endpoint's answer past its limit", async () => {
    const answer = endless(200)
    fetchMock.mockResolvedValueOnce(answer.response)
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(UNSENT)
    expect(answer.pulled()).toBeLessThan(20)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("sendFcm lets go of a sent message's answer (L3, PR #745)", () => {
  it("cancels the unread body so the connection is freed", async () => {
    const cancel = jest.fn()
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('{"name":"projects/x/messages/1"}'))
      },
      cancel,
    })
    fetchMock
      .mockResolvedValueOnce(minted())
      .mockResolvedValueOnce(new Response(body, { status: 200 }))
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(SENT)
    expect(cancel).toHaveBeenCalledTimes(1)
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

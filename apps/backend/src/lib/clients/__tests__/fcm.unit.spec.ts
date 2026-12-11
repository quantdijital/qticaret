import { verify } from "node:crypto"
import { forgetProcessCaches } from "../../cache/process-caches"
import { logger } from "../../logging"
import { FCM_KEYS, FCM_TOKEN } from "../../staff-push/__tests__/fcm-fixtures"
import { assertionOf, fcmMessageOf, fcmOutcomeOf, sendFcm } from "../fcm"
import { ACCESS, ACCOUNT, GONE, PAYLOAD, SENT, UNSENT, fcmError, json, minted } from "./fcm-helpers"

let fetchMock: jest.SpyInstance
beforeEach(() => {
  forgetProcessCaches()
  fetchMock = jest.spyOn(global, "fetch")
})
afterEach(() => {
  jest.restoreAllMocks()
})

describe("assertionOf", () => {
  it("signs Google's server-to-server claims with the account's key (RS256)", () => {
    const [head, body, signature] = assertionOf(ACCOUNT, 1_000).split(".")
    const header = JSON.parse(Buffer.from(head ?? "", "base64url").toString()) as unknown
    const claims = JSON.parse(Buffer.from(body ?? "", "base64url").toString()) as unknown
    expect(header).toEqual({ alg: "RS256", typ: "JWT", kid: ACCOUNT.keyId })
    expect(claims).toEqual({
      iss: ACCOUNT.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_000,
      exp: 4_600,
    })
    const signed = verify(
      "sha256",
      Buffer.from(`${head ?? ""}.${body ?? ""}`),
      FCM_KEYS.publicKey,
      Buffer.from(signature ?? "", "base64url")
    )
    expect(signed).toBe(true)
  })
})

describe("fcmMessageOf", () => {
  it("maps the push's four fields, the tag grouping on iOS and replacing on Android", () => {
    expect(fcmMessageOf(FCM_TOKEN, PAYLOAD, 1_000)).toEqual({
      message: {
        token: FCM_TOKEN,
        notification: { title: PAYLOAD.title, body: PAYLOAD.body },
        data: { url: PAYLOAD.url },
        android: {
          ttl: "86400s",
          notification: { tag: PAYLOAD.tag, channel_id: "shop_alerts" },
        },
        apns: {
          headers: { "apns-expiration": String(1_000 + 86_400) },
          payload: {
            aps: { alert: { title: PAYLOAD.title, body: PAYLOAD.body }, "thread-id": PAYLOAD.tag },
          },
        },
      },
    })
  })
})

describe("fcmOutcomeOf", () => {
  const outcome = async (response: Response) =>
    fcmOutcomeOf(response.status, (await response.json()) as unknown)

  it("reads a token unregistered or of another project as gone", async () => {
    await expect(outcome(fcmError(404, "NOT_FOUND", "UNREGISTERED"))).resolves.toBe("gone")
    await expect(outcome(fcmError(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH"))).resolves.toBe(
      "gone"
    )
  })

  it("reads only a bad token named as such as gone (review I3)", async () => {
    await expect(
      outcome(fcmError(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", ["message.token"]))
    ).resolves.toBe("gone")
    // Naming no field, or another: this server's message, the device kept
    await expect(outcome(fcmError(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT"))).resolves.toBe(
      "unsent"
    )
    await expect(
      outcome(fcmError(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", ["message.android.ttl"]))
    ).resolves.toBe("unsent")
  })

  it("reads the account or the APNs key refused as unsent, never the device's fault", async () => {
    await expect(outcome(fcmError(401, "UNAUTHENTICATED", "THIRD_PARTY_AUTH_ERROR"))).resolves.toBe(
      "unsent"
    )
    await expect(outcome(fcmError(403, "PERMISSION_DENIED"))).resolves.toBe("unsent")
  })

  it("reads FCM's passing trouble as unsent, never counted against the device (review L1)", async () => {
    await expect(outcome(fcmError(429, "RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED"))).resolves.toBe(
      "unsent"
    )
    await expect(outcome(fcmError(503, "UNAVAILABLE", "UNAVAILABLE"))).resolves.toBe("unsent")
    await expect(outcome(fcmError(500, "INTERNAL", "INTERNAL"))).resolves.toBe("unsent")
    expect(fcmOutcomeOf(502, null)).toBe("unsent")
  })

  it("counts an answer blaming nothing else as failed", () => {
    expect(fcmOutcomeOf(404, null)).toBe("failed")
    expect(fcmOutcomeOf(400, { error: { status: "FAILED_PRECONDITION" } })).toBe("failed")
  })
})

describe("sendFcm", () => {
  it("mints an access token once and sends to the project's HTTP v1 address", async () => {
    fetchMock
      .mockResolvedValueOnce(minted())
      .mockResolvedValueOnce(json(200, { name: "projects/x/messages/1" }))
      .mockResolvedValueOnce(json(200, { name: "projects/x/messages/2" }))

    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(SENT)
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(SENT)

    expect(fetchMock).toHaveBeenCalledTimes(3)
    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(tokenUrl).toBe("https://oauth2.googleapis.com/token")
    expect(tokenInit.body as string).toContain(
      "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer"
    )
    const [sendUrl, sendInit] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(sendUrl).toBe("https://fcm.googleapis.com/v1/projects/qt-test-project/messages:send")
    expect(sendInit.headers).toMatchObject({ authorization: `Bearer ${ACCESS}` })
    expect(JSON.parse(sendInit.body as string)).toMatchObject({ message: { token: FCM_TOKEN } })
  })

  it("answers gone for an unregistered token, logging nothing of it", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined)
    fetchMock
      .mockResolvedValueOnce(minted())
      .mockResolvedValueOnce(fcmError(404, "NOT_FOUND", "UNREGISTERED"))
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(GONE)
    expect(warn).not.toHaveBeenCalled()
  })

  it("answers unsent for FCM's trouble and a lost connection, logging the code alone", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined)
    fetchMock
      .mockResolvedValueOnce(minted())
      .mockResolvedValueOnce(fcmError(503, "UNAVAILABLE", "UNAVAILABLE"))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(UNSENT)
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(UNSENT)
    expect(warn.mock.calls[0]?.[0]).toMatchObject({
      event: "staff_push.send_failed",
      service: "fcm",
      status: 503,
      code: "UNAVAILABLE",
    })
    const logged = JSON.stringify(warn.mock.calls)
    expect(logged).not.toContain(FCM_TOKEN)
    expect(logged).not.toContain(ACCESS)
  })

  it("answers unsent when the account is refused, and asks again next time", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined)
    fetchMock
      .mockResolvedValueOnce(json(400, { error: "invalid_grant" }))
      .mockResolvedValueOnce(minted())
      .mockResolvedValueOnce(json(200, { name: "projects/x/messages/3" }))
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(UNSENT)
    await expect(sendFcm(ACCOUNT, FCM_TOKEN, PAYLOAD)).resolves.toEqual(SENT)
    expect(warn.mock.calls[0]?.[0]).toMatchObject({
      event: "staff_push.fcm_auth_failed",
      status: 400,
    })
  })
})

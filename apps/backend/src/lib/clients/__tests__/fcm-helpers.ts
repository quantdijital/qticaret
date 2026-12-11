import { fcmAccountOf } from "../../staff-push/fcm-account"
import { FCM_ENV, FCM_TOKEN } from "../../staff-push/__tests__/fcm-fixtures"
import type { FcmAnswer } from "../fcm"

const accountOrThrow = () => {
  const account = fcmAccountOf(FCM_ENV)
  if (!account) {
    throw new Error("the fixture's key file did not read")
  }
  return account
}

export const ACCOUNT = accountOrThrow()
export const PAYLOAD = {
  title: "Yeni sipariş #1001",
  body: "1.250 ₺",
  url: "/orders/x",
  tag: "orders.placed:o1",
}
// Built from parts: a whole literal reads as a real token to a secret scanner (review I4)
export const ACCESS = ["ya29", "sahte-erisim"].join(".")

export const SENT: FcmAnswer = { outcome: "sent", backOff: false }
export const GONE: FcmAnswer = { outcome: "gone", backOff: false }
export const UNSENT: FcmAnswer = { outcome: "unsent", backOff: false }

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })

export const fcmError = (
  status: number,
  name: string,
  errorCode?: string,
  fields?: string[],
  headers?: Record<string, string>
) =>
  json(
    status,
    {
      error: {
        code: status,
        message: `The registration token ${FCM_TOKEN} is not valid`,
        status: name,
        details: [
          ...(errorCode
            ? [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode }]
            : []),
          ...(fields
            ? [
                {
                  "@type": "type.googleapis.com/google.rpc.BadRequest",
                  fieldViolations: fields.map((field) => ({ field, description: "bad" })),
                },
              ]
            : []),
        ],
      },
    },
    headers
  )

export const minted = () =>
  json(200, { access_token: ACCESS, expires_in: 3599, token_type: "Bearer" })

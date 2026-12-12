import { createHmac, randomBytes } from "node:crypto"
import { svixHeader, verifySvixSignature } from "../svix"

const secret = `whsec_${randomBytes(24).toString("base64")}`
const body = JSON.stringify({ type: "email.bounced", data: { to: ["a@example.com"] } })

function sign(at: Date, id = "msg_2Kp3abc", key = secret, text = body) {
  const timestamp = String(Math.floor(at.getTime() / 1000))
  const signature = createHmac("sha256", Buffer.from(key.slice("whsec_".length), "base64"))
    .update(`${id}.${timestamp}.${text}`)
    .digest("base64")
  return { id, timestamp, signature: `v1,${signature}` }
}

describe("verifySvixSignature (adr/0036)", () => {
  const now = new Date("2026-12-11T10:00:00Z")
  const check = (
    signed: { id: string; timestamp: string; signature: string },
    overrides: Partial<{ secret: string; body: string; now: Date }> = {}
  ) =>
    verifySvixSignature({
      secret: overrides.secret ?? secret,
      body: overrides.body ?? body,
      now: overrides.now ?? now,
      ...signed,
    })

  it("takes these very bytes, signed with the secret, within five minutes", () => {
    const signed = sign(now)

    expect(check(signed)).toBe(true)
    // Several signatures while a secret rotates: one good one is enough
    expect(check({ ...signed, signature: `v1,eHl6 ${signed.signature}` })).toBe(true)
    expect(check(signed, { now: new Date(now.getTime() + 4 * 60 * 1000) })).toBe(true)
  })

  it("refuses other bytes, another secret, an old or future time and another version", () => {
    const signed = sign(now)

    expect(check(signed, { body: `${body} ` })).toBe(false)
    expect(check(signed, { secret: `whsec_${randomBytes(24).toString("base64")}` })).toBe(false)
    expect(check(signed, { now: new Date(now.getTime() + 6 * 60 * 1000) })).toBe(false)
    expect(check(signed, { now: new Date(now.getTime() - 6 * 60 * 1000) })).toBe(false)
    expect(check({ ...signed, signature: signed.signature.replace("v1", "v2") })).toBe(false)
  })

  it("refuses a malformed id, timestamp or secret without throwing", () => {
    const signed = sign(now)

    expect(check({ ...signed, id: "msg id/../x" })).toBe(false)
    expect(check({ ...signed, id: "" })).toBe(false)
    expect(check({ ...signed, timestamp: `${signed.timestamp}.5` })).toBe(false)
    expect(check({ ...signed, timestamp: "" })).toBe(false)
    expect(check(signed, { secret: "not-a-secret" })).toBe(false)
    expect(check(signed, { secret: "whsec_" })).toBe(false)
    expect(check({ ...signed, signature: "" })).toBe(false)
  })
})

describe("svixHeader", () => {
  it("reads a single value only", () => {
    expect(svixHeader({ "svix-id": "msg_1" }, "svix-id")).toBe("msg_1")
    expect(svixHeader({ "svix-id": ["msg_1", "msg_2"] }, "svix-id")).toBe("")
    expect(svixHeader({}, "svix-signature")).toBe("")
  })
})

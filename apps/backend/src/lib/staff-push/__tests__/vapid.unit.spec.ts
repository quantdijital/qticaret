import { checkStaffPushEnv, vapidOf } from "../vapid"

// Shapes only: a 65-byte and a 32-byte key in URL-safe base64, not a real pair
const PUBLIC_KEY = "B" + "A".repeat(86)
const PRIVATE_KEY = "C".repeat(43)
const SUBJECT = "mailto:ops@example.com"

const full = {
  STAFF_PUSH_VAPID_PUBLIC_KEY: PUBLIC_KEY,
  STAFF_PUSH_VAPID_PRIVATE_KEY: PRIVATE_KEY,
  STAFF_PUSH_VAPID_SUBJECT: SUBJECT,
}

describe("vapidOf", () => {
  it("gives the key pair when all three are set", () => {
    expect(vapidOf(full)).toEqual({
      subject: SUBJECT,
      publicKey: PUBLIC_KEY,
      privateKey: PRIVATE_KEY,
    })
  })

  it("takes an https subject", () => {
    expect(vapidOf({ ...full, STAFF_PUSH_VAPID_SUBJECT: "https://example.com" })).not.toBeNull()
  })

  it("is off (null) when any is missing, blank or malformed", () => {
    expect(vapidOf({})).toBeNull()
    expect(vapidOf({ ...full, STAFF_PUSH_VAPID_SUBJECT: undefined })).toBeNull()
    expect(vapidOf({ ...full, STAFF_PUSH_VAPID_PRIVATE_KEY: "  " })).toBeNull()
    expect(vapidOf({ ...full, STAFF_PUSH_VAPID_PUBLIC_KEY: "short" })).toBeNull()
    expect(vapidOf({ ...full, STAFF_PUSH_VAPID_SUBJECT: "http://example.com" })).toBeNull()
    expect(vapidOf({ ...full, STAFF_PUSH_VAPID_SUBJECT: "ops@example.com" })).toBeNull()
  })
})

describe("checkStaffPushEnv", () => {
  const issuesOf = (env: Record<string, string | undefined>) => {
    const issues: string[] = []
    checkStaffPushEnv(env, (path) => issues.push(path))
    return issues
  }

  it("takes all three or none", () => {
    expect(issuesOf({})).toEqual([])
    expect(issuesOf(full)).toEqual([])
  })

  it("names each one missing beside the others, never a value", () => {
    const issues: string[] = []
    checkStaffPushEnv({ STAFF_PUSH_VAPID_PUBLIC_KEY: PUBLIC_KEY }, (path, message) =>
      issues.push(`${path}: ${message}`)
    )
    expect(issues).toEqual([
      "STAFF_PUSH_VAPID_PRIVATE_KEY: is required with the other staff push variables",
      "STAFF_PUSH_VAPID_SUBJECT: is required with the other staff push variables",
    ])
    expect(issues.join()).not.toContain(PUBLIC_KEY)
  })
})

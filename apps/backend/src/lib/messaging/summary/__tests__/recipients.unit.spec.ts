import type { StaffRole } from "../../../staff/permissions"
import { localeOf, subscribedOf, summaryRecipients } from "../recipients"
import type { SummaryPref } from "../recipients"

/** Who gets the summary: staff only; owners by default, the others when they opt in. */

const OWNER = "user_01JOWNER0000000000000000001"
const ADMIN = "user_01JADMIN0000000000000000002"
const OPS = "user_01JOPS000000000000000000003"
const GONE = "user_01JGONE00000000000000000004"
const SECOND_OWNER = "user_01JOWNER0000000000000000005"

const users = [
  { id: OWNER, email: "owner@shop.example" },
  { id: ADMIN, email: "admin@shop.example" },
  { id: OPS, email: "ops@shop.example" },
  // Taken off the team: no role any more, whatever they said before
  { id: GONE, email: "gone@shop.example" },
  // An owner without an address cannot get it
  { id: SECOND_OWNER, email: null },
]

const roles = new Map<string, StaffRole>([
  [OWNER, "owner"],
  [ADMIN, "admin"],
  [OPS, "operations"],
  [SECOND_OWNER, "owner"],
])

const ids = (prefs: Map<string, SummaryPref>) =>
  summaryRecipients(users, roles, prefs).map((recipient) => recipient.user_id)

describe("summaryRecipients", () => {
  it("sends to owners by default and to no one else", () => {
    expect(summaryRecipients(users, roles, new Map())).toEqual([
      { user_id: OWNER, email: "owner@shop.example", role: "owner", locale: "tr" },
    ])
  })

  it("adds a member who opted in, in their language", () => {
    const prefs = new Map<string, SummaryPref>([[OPS, { subscribed: true, locale: "en" }]])
    expect(summaryRecipients(users, roles, prefs)).toContainEqual({
      user_id: OPS,
      email: "ops@shop.example",
      role: "operations",
      locale: "en",
    })
  })

  it("leaves out an owner who turned it off", () => {
    const prefs = new Map<string, SummaryPref>([[OWNER, { subscribed: false, locale: "tr" }]])
    expect(ids(prefs)).toEqual([])
  })

  it("keeps an owner's default when they only chose a language", () => {
    const prefs = new Map<string, SummaryPref>([[OWNER, { subscribed: null, locale: "en" }]])
    expect(summaryRecipients(users, roles, prefs)[0]?.locale).toBe("en")
  })

  it("never sends to a user without a role, even one who opted in", () => {
    const prefs = new Map<string, SummaryPref>([[GONE, { subscribed: true, locale: "tr" }]])
    expect(ids(prefs)).toEqual([OWNER])
  })
})

describe("subscribedOf and localeOf", () => {
  it("takes the member's word over the role's default", () => {
    expect(subscribedOf("owner", undefined)).toBe(true)
    expect(subscribedOf("admin", undefined)).toBe(false)
    expect(subscribedOf("readonly", { subscribed: true, locale: "tr" })).toBe(true)
    expect(subscribedOf("owner", { subscribed: false, locale: "tr" })).toBe(false)
  })

  it("falls back to Turkish for an unknown language", () => {
    expect(localeOf(undefined)).toBe("tr")
    expect(localeOf({ subscribed: null, locale: "de" })).toBe("tr")
    expect(localeOf({ subscribed: null, locale: "en" })).toBe("en")
  })
})

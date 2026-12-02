import type { StaffRole } from "../../../lib/staff/permissions"
import { audienceOf } from "../staff-audience"

const users = [
  { id: "u_owner", email: "Owner@Shop.test" },
  { id: "u_admin", email: "admin@shop.test" },
  { id: "u_ro", email: "ro@shop.test" },
  { id: "u_none", email: "norole@shop.test" },
]
const roles = new Map<string, StaffRole>([
  ["u_owner", "owner"],
  ["u_admin", "admin"],
  ["u_ro", "readonly"],
])
const emails = [
  "owner@shop.test",
  "admin@shop.test",
  "ro@shop.test",
  "norole@shop.test",
  "inbox@elsewhere.test",
]

describe("staff alert e-mail audience (security review D4 of #640)", () => {
  it("sends a marketplace issue to every staff role that sees the bell, with its role", () => {
    expect(audienceOf(emails, users, roles, "marketplaces.listing_rejected")).toEqual([
      { email: "owner@shop.test", role: "owner" },
      { email: "admin@shop.test", role: "admin" },
      { email: "ro@shop.test", role: "readonly" },
    ])
  })

  it("keeps a closed kind from the roles the bell keeps it from", () => {
    expect(audienceOf(emails, users, roles, "support.reply")).toEqual([
      { email: "owner@shop.test", role: "owner" },
    ])
  })

  it("sends nothing to an address that is nobody's or a user's without a role", () => {
    const kept = audienceOf(emails, users, roles, "marketplaces.credentials_invalid")
    expect(kept.map((recipient) => recipient.email)).not.toContain("inbox@elsewhere.test")
    expect(kept.map((recipient) => recipient.email)).not.toContain("norole@shop.test")
  })
})

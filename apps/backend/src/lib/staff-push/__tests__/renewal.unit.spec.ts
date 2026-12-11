import { renewalOf } from "../renewal"

const mine = (id: string) => ({ id, user_id: "user_1" })
const theirs = (id: string) => ({ id, user_id: "user_2" })

/**
 * A subscription the service worker renews, naming the old one (security
 * review, PR #734): saved only for the member the old one was saved for,
 * never for whoever's session happens to send it.
 */
describe("renewalOf", () => {
  it("refuses when the old subscription is another member's", () => {
    expect(renewalOf("user_1", theirs("spd_old"), null)).toBe("refuse")
    expect(renewalOf("user_1", theirs("spd_old"), mine("spd_new"))).toBe("refuse")
  })

  it("refuses an unknown old subscription unless the new one is already the caller's", () => {
    expect(renewalOf("user_1", null, null)).toBe("refuse")
    expect(renewalOf("user_1", null, theirs("spd_new"))).toBe("refuse")
    expect(renewalOf("user_1", null, mine("spd_new"))).toBe("renew")
  })

  it("puts the new subscription in the place of the caller's own old one", () => {
    expect(renewalOf("user_1", mine("spd_old"), null)).toBe("replace")
  })

  it("renews when the new one is the caller's too, and never takes another's new one", () => {
    expect(renewalOf("user_1", mine("spd_old"), mine("spd_new"))).toBe("renew")
    expect(renewalOf("user_1", mine("spd_1"), mine("spd_1"))).toBe("renew")
    expect(renewalOf("user_1", mine("spd_old"), theirs("spd_new"))).toBe("refuse")
  })
})

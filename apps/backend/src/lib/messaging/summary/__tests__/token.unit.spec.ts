import { unsubscribeToken } from "../../unsubscribe"
import { summaryOffToken, userOfSummaryToken } from "../token"

/**
 * The summary's one-click way out: signed for one member, its own purpose
 * in the MAC; a tampered, foreign or other member's token names nobody.
 */

const KEY = Buffer.alloc(32, 7)
const OTHER_KEY = Buffer.alloc(32, 9)
const ALICE = "user_01JABCDEFGHJKMNPQRSTVWXYZ0"
const BOB = "user_01JZYXWVTSRQPNMKJHGFEDCBA9"

describe("summary off token", () => {
  it("names the member it was made for", () => {
    const token = summaryOffToken(ALICE, KEY)
    expect(token.startsWith(`${ALICE}.`)).toBe(true)
    expect(userOfSummaryToken(token, KEY)).toBe(ALICE)
  })

  it("cannot be moved to another member", () => {
    const mac = summaryOffToken(ALICE, KEY).split(".")[1] ?? ""
    expect(userOfSummaryToken(`${BOB}.${mac}`, KEY)).toBeNull()
    expect(userOfSummaryToken(summaryOffToken(BOB, KEY), KEY)).toBe(BOB)
  })

  it("is refused when tampered with or signed by another key", () => {
    const token = summaryOffToken(ALICE, KEY)
    const last = token.at(-1) === "A" ? "B" : "A"
    expect(userOfSummaryToken(`${token.slice(0, -1)}${last}`, KEY)).toBeNull()
    expect(userOfSummaryToken(summaryOffToken(ALICE, OTHER_KEY), KEY)).toBeNull()
  })

  it("reads nothing that is not a user id and a MAC", () => {
    for (const bad of [
      "",
      "garbage",
      `${ALICE}.`,
      `${ALICE}.short`,
      `cus_01JABCDEFGHJKMNPQRSTVWXYZ0.${"a".repeat(43)}`,
      `user_lower.${"a".repeat(43)}`,
    ]) {
      expect(userOfSummaryToken(bad, KEY)).toBeNull()
    }
  })

  it("is not an unsubscribe token of another purpose under the same key", () => {
    expect(userOfSummaryToken(unsubscribeToken(ALICE, KEY), KEY)).toBeNull()
  })
})

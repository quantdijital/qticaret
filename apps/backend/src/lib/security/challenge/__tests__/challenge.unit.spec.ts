import { createHash, randomBytes } from "node:crypto"
import { checkChallenge, issueChallenge, solveChallenge, solves } from ".."

// A throwaway key for these checks only
const KEY = randomBytes(32)
const NOW = Date.UTC(2026, 9, 31, 4, 0, 0)

const solved = (bits = 10, scope: "register" | "login" = "register") => {
  const challenge = issueChallenge(scope, KEY, bits, NOW)
  return {
    challenge,
    header: `${challenge.token}.${solveChallenge(challenge.salt, challenge.bits)}`,
  }
}

describe("proof-of-work challenge", () => {
  it("refuses a challenge easier than asked now, and a shopper's for a staff sign-in (F15 review)", () => {
    const easy = checkChallenge(solved(10).header, "register", KEY, NOW, 12)
    const hard = checkChallenge(solved(12).header, "register", KEY, NOW, 12)
    const shopper = checkChallenge(solved(10, "login").header, "staff_login", KEY, NOW)

    expect(easy).toEqual({ ok: false, reason: "weak" })
    expect(hard).toMatchObject({ ok: true })
    expect(shopper).toEqual({ ok: false, reason: "scope" })
  })

  it("takes a solved challenge once per salt, for its own scope, until it lapses", () => {
    const { challenge, header } = solved()
    const check = checkChallenge(header, "register", KEY, NOW + 1000)

    expect(check).toMatchObject({ ok: true, until: NOW + 5 * 60 * 1000 })
    expect(checkChallenge(header, "login", KEY, NOW)).toEqual({ ok: false, reason: "scope" })
    expect(checkChallenge(header, "register", KEY, NOW + 5 * 60 * 1000 + 1)).toEqual({
      ok: false,
      reason: "expired",
    })
    expect(challenge.expires_at).toBe(new Date(NOW + 5 * 60 * 1000).toISOString())
    // The same salt gives the same single-use key, another salt another
    const again = checkChallenge(header, "register", KEY, NOW)
    const other = checkChallenge(solved().header, "register", KEY, NOW)
    expect(again.ok && check.ok && again.key === check.key).toBe(true)
    expect(other.ok && check.ok && other.key !== check.key).toBe(true)
  })

  it("refuses an unsolved, a forged and a malformed answer", () => {
    const { challenge, header } = solved()
    // The next nonce that does not solve it (one in 1,024 would)
    let bad = Number(header.split(".").pop()) + 1
    while (solves(challenge.salt, String(bad), challenge.bits)) {
      bad++
    }
    const wrongNonce = `${challenge.token}.${String(bad)}`
    // The token claims 11 bits where it was signed for 10
    const easier = header.replace(".10.", ".11.")

    expect(checkChallenge(wrongNonce, "register", KEY, NOW)).toEqual({
      ok: false,
      reason: "unsolved",
    })
    expect(checkChallenge(easier, "register", KEY, NOW)).toEqual({ ok: false, reason: "forged" })
    expect(checkChallenge(header, "register", randomBytes(32), NOW)).toEqual({
      ok: false,
      reason: "forged",
    })
    expect(checkChallenge(`${challenge.token}.x1`, "register", KEY, NOW)).toEqual({
      ok: false,
      reason: "malformed",
    })
    expect(checkChallenge("a.b.c", "register", KEY, NOW)).toEqual({
      ok: false,
      reason: "malformed",
    })
  })

  it("checks a bound challenge only for the address it was bound to", () => {
    const challenge = issueChallenge("ts_staff_login", KEY, 10, NOW, "198.51.100.7")
    const header = `${challenge.token}.${solveChallenge(challenge.salt, challenge.bits)}`
    const check = (bind?: string) =>
      checkChallenge(header, "ts_staff_login", KEY, NOW, undefined, bind)

    expect(check("198.51.100.7")).toMatchObject({ ok: true })
    expect(check("203.0.113.0")).toEqual({ ok: false, reason: "forged" })
    expect(check("2001:db8:1:2::/64")).toEqual({ ok: false, reason: "forged" })
    // Unbound it does not check either, nor does an unbound one check bound
    expect(check()).toEqual({ ok: false, reason: "forged" })
    const loose = solved()
    expect(checkChallenge(loose.header, "register", KEY, NOW, undefined, "x")).toEqual({
      ok: false,
      reason: "forged",
    })
    // The token's own shape is unchanged: six parts with the nonce
    expect(header.split(".")).toHaveLength(6)
  })

  it("holds the difficulty to its bounds", () => {
    expect(issueChallenge("login", KEY, 2, NOW).bits).toBe(10)
    expect(issueChallenge("login", KEY, 40, NOW).bits).toBe(24)
  })

  it("counts leading zero bits of the digest exactly", () => {
    const salt = "a".repeat(22)
    const nonce = solveChallenge(salt, 12)
    const digest = createHash("sha256").update(`${salt}${nonce}`).digest()

    expect(digest[0]).toBe(0)
    expect((digest[1] ?? 0xff) >> 4).toBe(0)
    expect(solves(salt, nonce, 12)).toBe(true)
    expect(solves(salt, nonce, 0)).toBe(true)
  })
})

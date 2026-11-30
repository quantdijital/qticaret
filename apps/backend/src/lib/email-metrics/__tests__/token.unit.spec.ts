import { randomBytes } from "node:crypto"
import {
  CLICK_PATH,
  MARK_SLOTS,
  OPEN_PATH,
  clickUrl,
  linkable,
  newNonce,
  openUrl,
  readMark,
  signMark,
  slotOf,
} from "../token"

const SECRET = randomBytes(32)
const OTHER = randomBytes(32)
const PERSON = "a".repeat(64)
const token = (person: string | null = null) => ({
  key: "campaign:camp_01ABC",
  nonce: "abcdefghijklmnop",
  person,
})

describe("the signed open and click marks (docs/27 M5)", () => {
  it("reads back what it signed, with and without a person", () => {
    expect(readMark("open", signMark("open", token(), "", SECRET), "", SECRET)).toEqual(token())
    expect(readMark("open", signMark("open", token(PERSON), "", SECRET), "", SECRET)).toEqual(
      token(PERSON)
    )
  })

  it("refuses another key's signature, a changed field and an open's mark used as a click", () => {
    const signed = signMark("open", token(), "", SECRET)
    expect(readMark("open", signed, "", OTHER)).toBeNull()
    const [key, nonce, person, mac] = signed.split(".")
    const forged = [key, "bbbbbbbbbbbbbbbb", person, mac].join(".")
    expect(readMark("open", forged, "", SECRET)).toBeNull()
    // A person slipped into a mark signed without one
    expect(readMark("open", [key, nonce, PERSON, mac].join("."), "", SECRET)).toBeNull()
    expect(readMark("click", signed, "", SECRET)).toBeNull()
  })

  it("ties a click to the exact target it was signed for (no open redirect)", () => {
    const url = "https://shop.example/urun?utm_campaign=x"
    const signed = signMark("click", token(), url, SECRET)
    expect(readMark("click", signed, url, SECRET)).toEqual(token())
    expect(readMark("click", signed, "https://evil.example/", SECRET)).toBeNull()
    expect(readMark("click", signed, `${url}&x=1`, SECRET)).toBeNull()
  })

  it("refuses malformed marks and counters no message names", () => {
    expect(readMark("open", undefined, "", SECRET)).toBeNull()
    expect(readMark("open", ["x", "y"], "", SECRET)).toBeNull()
    expect(readMark("open", "a.b.c", "", SECRET)).toBeNull()
    expect(readMark("open", "x".repeat(500), "", SECRET)).toBeNull()
    const bad = { key: "orders:everything", nonce: "abcdefghijklmnop", person: null }
    expect(readMark("open", signMark("open", bad, "", SECRET), "", SECRET)).toBeNull()
    const month = { key: "template:cart.reminder:2026-11", nonce: "abcdefghijklmnop", person: null }
    expect(readMark("open", signMark("open", month, "", SECRET), "", SECRET)).toEqual(month)
  })

  it("lets only absolute http(s) links through the redirect", () => {
    expect(linkable("https://shop.example/a")).toBe(true)
    expect(linkable("http://shop.example/a")).toBe(true)
    expect(linkable("javascript:alert(1)")).toBe(false)
    expect(linkable("//evil.example")).toBe(false)
    expect(linkable("/relative")).toBe(false)
    expect(linkable("mailto:a@b.c")).toBe(false)
    expect(linkable(`https://shop.example/${"a".repeat(2100)}`)).toBe(false)
  })

  it("builds the backend's addresses, the target in the click's query", () => {
    const open = new URL(openUrl("https://api.shop.example/", token(), SECRET))
    expect(open.pathname).toBe(OPEN_PATH)
    expect(readMark("open", open.searchParams.get("t"), "", SECRET)).toEqual(token())
    const target = "https://shop.example/a?b=1&c=2"
    const click = new URL(clickUrl("https://api.shop.example", token(), target, SECRET))
    expect(click.pathname).toBe(CLICK_PATH)
    expect(click.searchParams.get("u")).toBe(target)
    expect(readMark("click", click.searchParams.get("t"), target, SECRET)).toEqual(token())
  })

  it("draws nonces of the expected shape and spreads them over the slots", () => {
    const nonces = Array.from({ length: 2000 }, newNonce)
    expect(new Set(nonces).size).toBe(2000)
    nonces.forEach((nonce) => {
      expect(nonce).toMatch(/^[\w-]{16}$/)
    })
    const slots = nonces.map(slotOf)
    slots.forEach((slot) => {
      expect(slot).toBeGreaterThanOrEqual(0)
      expect(slot).toBeLessThan(MARK_SLOTS)
    })
    expect(slotOf(nonces[0] ?? "")).toBe(slots[0])
    expect(new Set(slots).size).toBeGreaterThan(1950)
  })
})

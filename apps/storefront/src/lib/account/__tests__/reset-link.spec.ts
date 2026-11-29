import { describe, expect, it } from "vitest"
import { decodeResetLink, encodeResetLink, resetLinkIn } from "../reset-link"

const JWT = "aaa.bbb.ccc"
const PAGE = "https://shop.example/hesap/sifre-yenile"

describe("resetLinkIn", () => {
  it("reads the key and the address from the fragment and cleans the address", () => {
    expect(resetLinkIn(`${PAGE}#token=${JWT}&email=a%40example.com`)).toEqual({
      link: { token: JWT, email: "a@example.com" },
      from: "fragment",
      clean: "/hesap/sifre-yenile",
    })
  })

  it("still reads an old link's query, and takes it out of the address", () => {
    expect(resetLinkIn(`${PAGE}?token=${JWT}&email=a%40example.com`)).toEqual({
      link: { token: JWT, email: "a@example.com" },
      from: "query",
      clean: "/hesap/sifre-yenile",
    })
  })

  it("prefers the fragment when both are there", () => {
    expect(resetLinkIn(`${PAGE}?token=x.y.z#token=${JWT}`).link).toEqual({
      token: JWT,
      email: null,
    })
  })

  it("keeps no malformed key, yet still cleans the address", () => {
    expect(resetLinkIn(`${PAGE}#token=<script>&email=a%40example.com`)).toEqual({
      link: null,
      from: null,
      clean: "/hesap/sifre-yenile",
    })
  })

  it("leaves a bare address alone", () => {
    expect(resetLinkIn(PAGE)).toEqual({ link: null, from: null, clean: null })
    expect(resetLinkIn("not a url").clean).toBeNull()
  })

  it("cuts an overlong address", () => {
    const email = `${"a".repeat(300)}@example.com`
    expect(resetLinkIn(`${PAGE}#token=${JWT}&email=${email}`).link?.email).toHaveLength(254)
  })
})

describe("the cookie's value", () => {
  it("round-trips, and a tampered one is no key", () => {
    const link = { token: JWT, email: "a@example.com" }
    expect(decodeResetLink(encodeResetLink(link))).toEqual(link)
    expect(decodeResetLink(encodeResetLink({ token: JWT, email: null }))).toEqual({
      token: JWT,
      email: null,
    })
    expect(decodeResetLink("token=nope")).toBeNull()
    expect(decodeResetLink(undefined)).toBeNull()
  })
})

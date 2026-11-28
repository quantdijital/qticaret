import { notFoundKey, notFoundKeyParts } from "../not-found-key"

describe("notFoundKey (docs/24 §3 B-4)", () => {
  it("keeps one path's 404s apart by language", () => {
    expect(notFoundKey("tr", "/x")).not.toBe(notFoundKey("en", "/x"))
  })

  it("splits back into the language and the path, a `|` in the path included", () => {
    expect(notFoundKeyParts(notFoundKey("en", "/a|b"))).toEqual(["en", "/a|b"])
    expect(notFoundKeyParts(notFoundKey("tr", "/x"))).toEqual(["tr", "/x"])
  })
})

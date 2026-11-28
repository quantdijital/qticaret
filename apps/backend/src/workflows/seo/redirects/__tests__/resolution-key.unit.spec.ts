import { parseRequestPath } from "../../../../lib/seo/redirects"
import { resolutionKey } from "../resolution-key"

const request = (raw: string) => {
  const parsed = parseRequestPath(raw)
  if (parsed === null) {
    throw new Error(`not a request path: ${raw}`)
  }
  return parsed
}

describe("resolutionKey (docs/24 §5 row 6)", () => {
  it("keys a cached answer by the registry's language first, Turkish until F19 B", () => {
    expect(resolutionKey(request("/urun/x?sayfa=2"))).toBe("tr|/urun/x?sayfa=2")
  })

  it("never shares an answer between two languages of one path", () => {
    expect(resolutionKey(request("/urun/x"), "en")).not.toBe(resolutionKey(request("/urun/x")))
  })
})

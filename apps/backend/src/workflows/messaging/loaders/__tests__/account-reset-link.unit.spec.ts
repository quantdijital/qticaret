import { brandOf } from "../../brand"
import { loadPasswordReset } from "../account"

jest.mock("../../brand", () => ({ brandOf: jest.fn() }))

const brand = brandOf as jest.MockedFunction<typeof brandOf>
const container = { resolve: jest.fn() }

/**
 * A customer's reset link carries its key after `#`, as a staff one's: a
 * fragment never reaches an access log, a proxy or a Referer.
 */
describe("loadPasswordReset", () => {
  it("puts the token and the address in the fragment, none in the query", async () => {
    brand.mockResolvedValue({ storefrontUrl: "https://shop.example" } as Awaited<
      ReturnType<typeof brandOf>
    >)
    const loaded = await loadPasswordReset(container, "authid_1", {
      email: "a@example.com",
      token: "a.b.c",
    })
    const url = new URL(loaded?.vars.resetUrl ?? "")
    expect(url.pathname).toBe("/hesap/sifre-yenile")
    expect(url.search).toBe("")
    expect(url.hash).toBe("#token=a.b.c&email=a%40example.com")
    expect(loaded?.recipients).toEqual({ email: "a@example.com" })
  })

  it("sends nothing without the storefront's address", async () => {
    brand.mockResolvedValue({ storefrontUrl: null } as unknown as Awaited<
      ReturnType<typeof brandOf>
    >)
    const loaded = await loadPasswordReset(container, "authid_1", {
      email: "a@example.com",
      token: "a.b.c",
    })
    expect(loaded).toBeNull()
  })
})

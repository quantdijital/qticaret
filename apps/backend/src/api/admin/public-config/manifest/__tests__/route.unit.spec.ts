import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { GET } from "../route"

function call() {
  const scope = {
    resolve: (key: string) =>
      key === "query"
        ? { graph: () => Promise.resolve({ data: [{ name: "Deneme Dükkanı" }] }) }
        : { getSection: () => Promise.resolve({ brand_color: "#123456" }) },
  }
  const set = jest.fn()
  const send = jest.fn<undefined, [string]>()
  const res = { set, send } as unknown as MedusaResponse
  return { run: () => GET({ scope } as unknown as MedusaRequest, res), set, send }
}

/** adr/0094 §2: the panel's manifest, public, kept a few minutes (security review, PR #734). */
describe("GET /admin/public-config/manifest", () => {
  it("is kept five minutes by the browser and proxies, as a manifest", async () => {
    const { run, set, send } = call()
    await run()
    expect(set).toHaveBeenCalledWith({
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    })
    const body = JSON.parse(String(send.mock.calls[0]?.[0])) as { name?: string }
    expect(body.name).toBe("Deneme Dükkanı")
  })
})

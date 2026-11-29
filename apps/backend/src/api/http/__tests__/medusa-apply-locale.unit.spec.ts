import { applyLocale } from "@medusajs/framework/http"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

/**
 * Pins how Medusa's own `applyLocale` (framework
 * `http/middlewares/apply-locale.js`, mounted with `app.use("/store", …)`
 * before any of our middlewares) treats a `locale` query that is no string.
 * Express's query parser (qs) makes `?locale=a&locale=b` and `?locale[]=en`
 * an array and `?locale[x]=1` an object; `normalizeLocale` then calls
 * `.split` on it and the async middleware rejects with a TypeError. Express 4
 * does not catch a rejected middleware promise and Medusa's CLI only logs
 * unhandled rejections, so the request gets no response at all: no status,
 * no body (nothing internal leaks, but the socket stays open until the
 * client gives up; no server timeout is set). Checked by hand on 2.22.6 and
 * 2.22.7. Our middlewares run after it and cannot step in without patching
 * Medusa; see the C1 PR for the follow-up. When Medusa fixes this, this
 * test fails: replace it with an HTTP test for the new answer.
 */
const requestWith = (locale: unknown) => {
  const query: Record<string, unknown> = { locale }
  return {
    query,
    get: () => undefined,
  } as unknown as MedusaRequest & { locale?: string }
}

describe("Medusa applyLocale (2.22.7)", () => {
  it("normalizes a single query value and drops it from the query", async () => {
    const req = requestWith("EN-us")
    const next = jest.fn()
    await applyLocale(req, {} as MedusaResponse, next)
    expect(req.locale).toBe("en-US")
    expect(req.query).not.toHaveProperty("locale")
    expect(next).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["a repeated parameter", ["a", "b"]],
    ["a bracketed list", ["en"]],
    ["a bracketed object", { x: "1" }],
  ])("rejects %s without calling next", async (_name, locale) => {
    const req = requestWith(locale)
    const next = jest.fn()
    await expect(applyLocale(req, {} as MedusaResponse, next)).rejects.toThrow(TypeError)
    expect(next).not.toHaveBeenCalled()
  })
})

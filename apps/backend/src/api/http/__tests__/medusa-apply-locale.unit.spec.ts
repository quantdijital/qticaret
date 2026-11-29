import { applyLocale } from "@medusajs/framework/http"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * Pins Medusa's own `applyLocale` (framework
 * `http/middlewares/apply-locale.js`, mounted with `app.use("/store", …)`
 * before any of our middlewares) as patched by
 * `patches/@medusajs__framework@2.22.7.patch`.
 *
 * Unpatched, Express's query parser (qs) makes `?locale=a&locale=b` and
 * `?locale[]=en` an array and `?locale[x]=1` an object; `normalizeLocale`
 * then calls `.split` on it and the async middleware rejects with a
 * TypeError. Express 4 drops a rejected middleware promise and Medusa's CLI
 * only logs unhandled rejections, so the request was never answered (a cheap
 * connection-exhaustion DoS on every `/store` route). Nothing that runs
 * before it on `/store` is ours to configure, hence the patch: such a query
 * now goes to `next` as a 400 `invalid_data`.
 *
 * When Medusa is upgraded, pnpm fails the install on the unused patch; check
 * whether the new release guards this itself and drop or move the patch.
 */
const requestWith = (locale: unknown) => {
  const query: Record<string, unknown> = { locale }
  return {
    query,
    get: () => undefined,
  } as unknown as MedusaRequest & { locale?: string }
}

describe("Medusa applyLocale (2.22.7, patched)", () => {
  it("normalizes a single query value and drops it from the query", async () => {
    const req = requestWith("EN-us")
    const next = jest.fn()
    await applyLocale(req, {} as MedusaResponse, next)
    expect(req.locale).toBe("en-US")
    expect(req.query).not.toHaveProperty("locale")
    expect(next).toHaveBeenCalledWith()
  })

  it("passes on without a locale when the query has none", async () => {
    const req = requestWith(undefined)
    const next = jest.fn()
    await applyLocale(req, {} as MedusaResponse, next)
    expect(req.locale).toBeUndefined()
    expect(next).toHaveBeenCalledWith()
  })

  it.each([
    ["a repeated parameter", ["a", "b"]],
    ["a bracketed list", ["en"]],
    ["a bracketed object", { x: "1" }],
  ])("hands %s to next as invalid data, never rejecting", async (_name, locale) => {
    const req = requestWith(locale)
    const next = jest.fn<undefined, [unknown?]>()
    await expect(applyLocale(req, {} as MedusaResponse, next)).resolves.toBeUndefined()
    expect(next).toHaveBeenCalledTimes(1)
    const error = next.mock.calls[0]?.[0] as MedusaError
    expect(error).toBeInstanceOf(MedusaError)
    expect(error.type).toBe(MedusaError.Types.INVALID_DATA)
    expect(req.locale).toBeUndefined()
  })

  it("is the patched file the workspace declares", () => {
    const source = readFileSync(
      join(require.resolve("@medusajs/framework/http"), "../middlewares/apply-locale.js"),
      "utf8"
    )
    expect(source).toContain("Patched (qticaret)")
  })
})

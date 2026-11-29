import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { z } from "@medusajs/framework/zod"
import { validateBodyByLocale } from "../translation-body"
import { AdminTranslateBrand, AdminTranslateContent } from "../translation-validators"

type Next = (error?: unknown) => void

/** Runs the middleware once; what `next` got, and which branch ran. */
async function run(
  query: Record<string, unknown>,
  body: Record<string, unknown>,
  translation: z.ZodType = AdminTranslateContent
) {
  const calls: string[] = []
  const source = (_req: MedusaRequest, _res: MedusaResponse, next: Next) => {
    calls.push("source")
    next()
  }
  const req = { query, body } as unknown as MedusaRequest
  const error = await new Promise<unknown>((resolve) => {
    void validateBodyByLocale("content_entry", source, translation)(
      req,
      {} as MedusaResponse,
      (failure?: unknown) => {
        resolve(failure)
      }
    )
  })
  return { error, calls, req }
}

const keyOf = (error: unknown) => (error as { safeMessage?: string } | undefined)?.safeMessage

describe("validateBodyByLocale", () => {
  it("leaves a save without a language (or in Turkish) to the Turkish validator", async () => {
    expect((await run({}, { handle: "x" })).calls).toEqual(["source"])
    expect((await run({ locale: "tr" }, { handle: "x" })).calls).toEqual(["source"])
  })

  it("refuses an unknown language", async () => {
    expect(keyOf((await run({ locale: "de" }, { title: "x" })).error)).toBe(
      "translation.locale_invalid"
    )
  })

  it("refuses a field that does not change by language, by name", async () => {
    const { error, calls } = await run({ locale: "en" }, { title: "Care", handle: "care" })
    expect(calls).toEqual([])
    expect(keyOf(error)).toBe("translation.field_not_translatable")
    expect((error as { field?: string }).field).toBe("handle")
  })

  it("validates the translated fields and the review state", async () => {
    const { error, req } = await run(
      { locale: "en" },
      { title: "Knife care", translation_status: "draft" }
    )
    expect(error).toBeUndefined()
    expect(req.validatedBody).toEqual({ title: "Knife care", translation_status: "draft" })
    expect((await run({ locale: "en" }, { translation_status: "published" })).error).toBeDefined()
  })

  it("asks one description of a brand per save", () => {
    expect(AdminTranslateBrand.safeParse({ description: "a", description_doc: null }).success).toBe(
      false
    )
    expect(AdminTranslateBrand.safeParse({ name: "Victorinox" }).success).toBe(true)
  })
})

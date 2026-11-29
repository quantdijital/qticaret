import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { isValidationError } from "../../../lib/errors"
import { TRANSLATION_ROUTES, refuseUnsupportedTranslationLocales } from "../translation-routes"
import { requireUserActor } from "../actor"

const run = (body: unknown) => {
  const next = jest.fn<undefined, [unknown?]>()
  const res = { once: jest.fn() } as unknown as MedusaResponse
  refuseUnsupportedTranslationLocales({ body } as MedusaRequest, res, next)
  expect(next).toHaveBeenCalledTimes(1)
  return next.mock.calls[0]?.[0]
}

describe("refuseUnsupportedTranslationLocales", () => {
  it("lets translations into a storefront language through", () => {
    expect(
      run({
        create: [
          { reference: "product", reference_id: "prod_1", locale_code: "en", translations: {} },
        ],
        update: [{ id: "trans_1", translations: { title: "Knife" } }],
        delete: ["trans_2"],
      })
    ).toBeUndefined()
  })

  it.each([
    ["a create", { create: [{ locale_code: "fr-FR" }] }],
    ["a create in the default language", { create: [{ locale_code: "tr" }] }],
    ["a create with Medusa's regional code", { create: [{ locale_code: "en-US" }] }],
    ["an update to another language", { update: [{ id: "trans_1", locale_code: "de" }] }],
  ])("refuses %s", (_name, body) => {
    const error = run(body)
    expect(isValidationError(error)).toBe(true)
    expect(error).toMatchObject({
      safeMessage: "translations.locale_unsupported",
      field: "locale_code",
    })
  })

  it("leaves a body without entries to Medusa's validator", () => {
    expect(run(undefined)).toBeUndefined()
    expect(run({ delete: ["trans_1"] })).toBeUndefined()
  })

  it("guards Medusa's only translation write route", () => {
    expect(TRANSLATION_ROUTES[0]).toEqual({
      matcher: "/admin/translations/batch",
      methods: ["POST"],
      middlewares: [refuseUnsupportedTranslationLocales],
    })
    // The status and summary routes only read (docs/24 C6)
    expect(
      TRANSLATION_ROUTES.filter((route) => route.methods.every((method) => method === "GET")).map(
        (route) => route.matcher
      )
    ).toEqual(["/admin/translations/status", "/admin/translations/summary"])
  })

  it("lets only a signed-in person ask for AI drafts and approve them (docs/24 C7)", () => {
    const writes = TRANSLATION_ROUTES.slice(1).filter((route) =>
      route.methods.some((method) => method !== "GET")
    )
    expect(writes).toEqual([
      expect.objectContaining({ matcher: "/admin/translations/ai", methods: ["POST"] }),
      expect.objectContaining({ matcher: "/admin/translations/approve", methods: ["POST"] }),
    ])
    for (const route of writes) {
      expect(route.middlewares[0]).toBe(requireUserActor)
    }
  })
})

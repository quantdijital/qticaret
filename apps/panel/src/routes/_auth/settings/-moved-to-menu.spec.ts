import { isRedirect } from "@tanstack/react-router"
import { describe, expect, it } from "vitest"
import { Route as AddonTemplate } from "./attributes/addon-templates/$id"
import { Route as Attributes } from "./attributes/index"
import { Route as Einvoice } from "./einvoice"
import { Route as Shipping } from "./shipping/index"

/** The redirect an old address throws for this search and these params. */
function redirectFor(
  route: { options: { beforeLoad?: unknown } },
  { search = {}, params = {} }: { search?: object; params?: object } = {}
) {
  const beforeLoad = route.options.beforeLoad as (context: {
    search: object
    params: object
  }) => void
  try {
    beforeLoad({ search, params })
  } catch (thrown) {
    if (isRedirect(thrown)) {
      return thrown.options
    }
    throw thrown
  }
  throw new Error("no redirect")
}

/** Kargo ve teslimat, KDV oranları and Ürün özellikleri left Ayarlar for the menu (the owner, 2026-12-12). */
describe("the old settings addresses of the menu's new items", () => {
  it("opens Kargo ve teslimat on the same tab", () => {
    expect(redirectFor(Shipping, { search: { part: "options" } })).toMatchObject({
      to: "/shipping",
      search: { part: "options" },
    })
    expect(redirectFor(Shipping)).toMatchObject({ to: "/shipping", search: {} })
  })

  it("opens KDV oranları, and the tabs that moved elsewhere where they went", () => {
    expect(redirectFor(Einvoice)).toMatchObject({ to: "/taxes" })
    expect(redirectFor(Einvoice, { search: { part: "carriers" } })).toMatchObject({
      to: "/shipping",
      search: { part: "carriers" },
    })
    expect(redirectFor(Einvoice, { search: { part: "accounting" } })).toMatchObject({
      to: "/extensions/$id",
      params: { id: "accounting_package" },
    })
  })

  it("opens Ürün özellikleri and an add-on group's own page", () => {
    expect(redirectFor(Attributes)).toMatchObject({ to: "/attributes" })
    expect(redirectFor(AddonTemplate, { params: { id: "tpl_1" } })).toMatchObject({
      to: "/attributes/addon-templates/$id",
      params: { id: "tpl_1" },
    })
  })
})

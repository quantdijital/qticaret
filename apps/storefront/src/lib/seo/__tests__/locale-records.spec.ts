import { describe, expect, it, vi } from "vitest"
import type { Resolution } from "@qticaret/types"
import { localeRecordOf, prefixedLocation } from "../locale-records"

/**
 * A record under `/en` (docs/24 C8, K10, K11): the English registry answers
 * it; a page the gate opened is drawn at its path without the prefix, an
 * old slug moves within English, a closed or unknown one is a 404.
 */
const answering = (answer: Resolution | null) => vi.fn(() => Promise.resolve(answer))

describe("a record's address under a language prefix", () => {
  it("draws a found page by the catch-all at the path without the prefix", async () => {
    const resolve = answering({
      type: "entity",
      path: "/product/chef-knife",
      entity_type: "product",
      entity_id: "p_1",
    })
    await expect(localeRecordOf("/en/product/chef-knife", "", "en", resolve)).resolves.toEqual({
      kind: "page",
      rest: "/product/chef-knife",
    })
    expect(resolve).toHaveBeenCalledWith("/product/chef-knife")
  })

  it("moves an old English slug within English, its query kept", async () => {
    const resolve = answering({
      type: "redirect",
      path: "/product/old",
      status: 301,
      location: "/product/new?variant=v_1",
    })
    await expect(localeRecordOf("/en/product/old", "?variant=v_1", "en", resolve)).resolves.toEqual(
      { kind: "redirect", location: "/en/product/new?variant=v_1", status: 301 }
    )
    expect(prefixedLocation("en", "/")).toBe("/en")
  })

  it("is a 404 when the gate keeps it closed, and never asks for the storefront's own paths", async () => {
    await expect(
      localeRecordOf("/en/product/half", "", "en", answering({ type: "not_found", path: null }))
    ).resolves.toEqual({ kind: "missing" })
    await expect(
      localeRecordOf("/en/blog/x", "", "en", answering({ type: "gone", path: "/blog/x" }))
    ).resolves.toEqual({ kind: "gone" })
    const resolve = answering(null)
    await expect(localeRecordOf("/en/sepet", "", "en", resolve)).resolves.toEqual({
      kind: "missing",
    })
    expect(resolve).not.toHaveBeenCalled()
  })
})

import { describe, expect, it, vi } from "vitest"
import type { Resolution } from "@qticaret/types"
import { previewResolution, withoutPrefix } from "../preview-language"
import type { PreviewReads } from "../preview-language"

/**
 * The theme editor's preview in another storefront language (adr/0089 Ek
 * C5): a record's page is drawn at its address in that language, found
 * from the editor's Turkish sample or the frame's own link; a record with
 * no page there shows the draft's home page, never its Turkish page.
 */

const entity = (path: string, id = "prod_1"): Resolution => ({
  type: "entity",
  path,
  entity_type: "product",
  entity_id: id,
})
const missing: Resolution = { type: "not_found", path: null }
const url = (path: string) => new URL(path, "http://storefront.invalid")

function reads(own: Record<string, Resolution>, turkish: Record<string, Resolution> = {}) {
  return {
    resolve: vi.fn((path: string) => Promise.resolve(own[path] ?? missing)),
    resolveDefault: vi.fn((path: string) => Promise.resolve(turkish[path] ?? missing)),
    pathOf: vi.fn((_type: string, id: string) =>
      Promise.resolve(id === "prod_1" ? "/en/knife" : null)
    ),
  } satisfies PreviewReads
}

describe("a design preview's record page by language", () => {
  it("drops only the language's own prefix", () => {
    expect(withoutPrefix("/en/knife", "en")).toBe("/knife")
    expect(withoutPrefix("/en", "en")).toBe("/")
    expect(withoutPrefix("/english", "en")).toBe("/english")
    expect(withoutPrefix("/en/knife", "tr")).toBe("/en/knife")
  })

  it("resolves the Turkish path as it is, asking nothing more", async () => {
    const asked = reads({ "/urun/bicak?renk=siyah": entity("/urun/bicak") })
    const shown = await previewResolution(url("/urun/bicak?renk=siyah"), "tr", asked)
    expect(shown.page).toEqual(entity("/urun/bicak"))
    expect(shown.url.pathname).toBe("/urun/bicak")
    expect(asked.resolve).toHaveBeenCalledTimes(1)
    expect(asked.resolveDefault).not.toHaveBeenCalled()
    expect(asked.pathOf).not.toHaveBeenCalled()
  })

  it("draws a link followed in the English frame at its own address", async () => {
    const asked = reads({ "/knife": entity("/knife") })
    const shown = await previewResolution(url("/en/knife"), "en", asked)
    expect(shown.page).toEqual(entity("/knife"))
    expect(shown.url.pathname).toBe("/knife")
    expect(asked.resolveDefault).not.toHaveBeenCalled()
  })

  it("finds the editor's Turkish sample at its English address, its query kept", async () => {
    const asked = reads(
      { "/knife?renk=siyah": entity("/knife") },
      { "/urun/bicak?renk=siyah": entity("/urun/bicak") }
    )
    const shown = await previewResolution(url("/urun/bicak?renk=siyah"), "en", asked)
    expect(asked.pathOf).toHaveBeenCalledWith("product", "prod_1")
    expect(shown.page).toEqual(entity("/knife"))
    expect(shown.url.pathname).toBe("/knife")
    expect(shown.url.search).toBe("?renk=siyah")
  })

  it("never draws a record with no English page in Turkish (the draft's home instead)", async () => {
    const asked = reads({}, { "/urun/yarim": entity("/urun/yarim", "prod_2") })
    const shown = await previewResolution(url("/urun/yarim"), "en", asked)
    expect(shown.page.type).toBe("not_found")
    // The Turkish answer is only used to find the record, never drawn
    expect(asked.resolve).toHaveBeenCalledTimes(1)
  })
})

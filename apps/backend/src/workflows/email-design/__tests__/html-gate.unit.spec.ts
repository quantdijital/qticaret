import { EMAIL_DESIGN_DEFAULTS } from "../../../lib/email-design/brand"
import type { EmailDesign } from "../../../lib/email-design/schema"
import type { MedusaContainer } from "@medusajs/framework/types"
import { assertHtmlAllowed, assertHtmlImages } from "../records"

/** The HTML block (docs/27): a campaign save takes it only while the shop has it on. */

const containerWith = (allow: boolean) => ({
  resolve: () => ({
    getSection: () => Promise.resolve({ ...EMAIL_DESIGN_DEFAULTS, allow_html_block: allow }),
  }),
})

const design = (kinds: ("html" | "divider")[]): EmailDesign => ({
  type: "email",
  version: 1,
  blocks: kinds.map((kind, index) =>
    kind === "html"
      ? { kind, id: `blk${String(index)}x`, code: "<p>a</p>" }
      : { kind, id: `blk${String(index)}x` }
  ),
})

describe("assertHtmlAllowed", () => {
  it("is off by default", () => {
    expect(EMAIL_DESIGN_DEFAULTS.allow_html_block).toBe(false)
  })

  it("refuses an HTML block while the setting is off", async () => {
    await expect(assertHtmlAllowed(containerWith(false), design(["html"]), "body")).rejects.toThrow(
      "email_design.html_block_disabled"
    )
  })

  it("takes it with the setting on, and a design without one either way", async () => {
    await expect(
      assertHtmlAllowed(containerWith(true), design(["html"]), "body")
    ).resolves.toBeUndefined()
    await expect(
      assertHtmlAllowed(containerWith(false), design(["divider"]), "body")
    ).resolves.toBeUndefined()
  })
})

describe("assertHtmlImages", () => {
  const LIBRARY = "https://cdn.magaza.example/media/kis.jpg"
  // The media library holds LIBRARY only, no SVG
  const media = {
    listMediaAssets: jest.fn((filter: { url: string[]; mime_type?: string }) =>
      Promise.resolve(
        filter.mime_type
          ? []
          : filter.url.filter((url) => url === LIBRARY).map((url) => ({ id: "med_1", url }))
      )
    ),
  }
  const container = { resolve: () => media } as unknown as MedusaContainer
  const withCode = (code: string): EmailDesign => ({
    type: "email",
    version: 1,
    blocks: [{ kind: "html", id: "raw1", code }],
  })

  it("takes pictures from the media library and inline rasters", async () => {
    await expect(
      assertHtmlImages(
        container,
        withCode(`<img src="${LIBRARY}"><img src="data:image/png;base64,iVBO">`),
        "body"
      )
    ).resolves.toBeUndefined()
  })

  it("refuses an outside picture (a tracking pixel) with its own code", async () => {
    await expect(
      assertHtmlImages(
        container,
        withCode(`<img src="${LIBRARY}"><img src="https://tracker.example/p.gif" width="1">`),
        "translations.en.body"
      )
    ).rejects.toMatchObject({
      safeMessage: "email_design.html_image_unknown",
      field: "translations.en.body",
    })
  })
})

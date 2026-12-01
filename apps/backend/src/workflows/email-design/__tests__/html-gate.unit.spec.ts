import { EMAIL_DESIGN_DEFAULTS } from "../../../lib/email-design/brand"
import type { EmailDesign } from "../../../lib/email-design/schema"
import { assertHtmlAllowed } from "../records"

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

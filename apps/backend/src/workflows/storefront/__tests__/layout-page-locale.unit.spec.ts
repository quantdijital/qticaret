import type { MedusaContainer } from "@medusajs/framework/types"
import { layoutDocument } from "../../../lib/storefront/layout"
import {
  layoutPagesComplete,
  layoutTextReports,
} from "../../../lib/storefront/layout-texts-localize"
import type { LayoutTextMap } from "../../../lib/storefront/layout-texts"
import { pageDesignIn } from "../layout-page-read"
import type { PageDesign } from "../layout-page-read"
import { pagesWholeIn, pagesWholeInDesign } from "../layout-page-whole"
import { publishedRead } from "../layout-published"
import { layoutEdition } from "../layout-row"
import { publishedLayoutTexts } from "../layout-texts"

/**
 * docs/24 C8, K22: a content page in another language is its design's
 * sections in that language alone. A page the design does not lay out of
 * its own sections (no entry, or its text in an older entry's slot) would
 * draw its Turkish body: it is no page there, and never whole for the gate.
 */

jest.mock("../layout-texts", () => ({ publishedLayoutTexts: jest.fn() }))
jest.mock("../layout-row", () => ({
  ...jest.requireActual<object>("../layout-row"),
  layoutEdition: jest.fn(),
}))
jest.mock("../layout-published", () => ({
  ...jest.requireActual<object>("../layout-published"),
  publishedRead: jest.fn(),
}))

const PAGE = "cnt_01KABOUT0000000000000000"
const OTHER = "cnt_01KOTHER0000000000000000"
const stats = {
  id: "rakamlar02",
  type: "stats",
  title: "Rakamlarla biz",
  items: [
    { value: "20 yıl", label: "Tecrübe" },
    { value: "10.000+", label: "Mutlu müşteri" },
  ],
}
const doc = layoutDocument.parse({ pages: [{ page_id: PAGE, sections: [stats] }] })
const design: PageDesign = { document: doc, text_at: {} }
const english: LayoutTextMap = {
  rakamlar02: {
    title: "Our numbers",
    "items.0.value": "20 years",
    "items.0.label": "Experience",
    "items.1.value": "10,000+",
    "items.1.label": "Happy customers",
  },
}
const container = {} as MedusaContainer

const textsAre = (texts: LayoutTextMap) =>
  jest.mocked(publishedLayoutTexts).mockResolvedValue(texts)

describe("a content page's design in another language", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("gives the page's sections with the language's texts, no older entry's slot", async () => {
    textsAre(english)
    const shown = await pageDesignIn(container, { ...design, text_at: {} }, PAGE, "en")
    expect(shown?.text_at).toEqual({})
    expect(shown?.document.pages[0]?.sections[0]).toMatchObject({
      id: "rakamlar02",
      title: "Our numbers",
      items: [
        { value: "20 years", label: "Experience" },
        { value: "10,000+", label: "Happy customers" },
      ],
    })
    expect(publishedLayoutTexts).toHaveBeenCalledWith(container, "en")
  })

  it("leaves out a section lacking a required text, never the Turkish one", async () => {
    textsAre({ rakamlar02: { title: "Our numbers" } })
    const shown = await pageDesignIn(container, design, PAGE, "en")
    expect(shown?.document.pages[0]?.sections).toEqual([])
    expect(JSON.stringify(shown)).not.toContain("Tecrübe")
  })

  it("leaves out a help box with none of its words there, not an empty box; the page not whole", async () => {
    const help = { id: "yardim001", type: "help", title: "Hangi bıçak?", text: "Yazın." }
    const helped: PageDesign = {
      document: layoutDocument.parse({ pages: [{ page_id: PAGE, sections: [help] }] }),
      text_at: {},
    }
    textsAre({})
    const bare = await pageDesignIn(container, helped, PAGE, "en")
    expect(bare?.document.pages[0]?.sections).toEqual([])
    const reports = layoutTextReports(helped.document, {})
    expect(layoutPagesComplete(reports).pages[PAGE]).toBe(false)
    textsAre({ yardim001: { title: "Which knife?" } })
    const titled = await pageDesignIn(container, helped, PAGE, "en")
    expect(titled?.document.pages[0]?.sections).toMatchObject([
      { id: "yardim001", title: "Which knife?" },
    ])
    expect(JSON.stringify(titled)).not.toContain("Yazın")
  })

  it("is null for a page without an entry or with its text in an older entry's slot", async () => {
    textsAre(english)
    expect(await pageDesignIn(container, design, OTHER, "en")).toBeNull()
    expect(
      await pageDesignIn(container, { ...design, text_at: { [PAGE]: 0 } }, PAGE, "en")
    ).toBeNull()
    expect(publishedLayoutTexts).not.toHaveBeenCalled()
  })
})

describe("a content page's design whole in a language (the C8 gate)", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("is whole when the design lays it out and its parts are whole", () => {
    expect(pagesWholeIn(design, { pages: { [PAGE]: true } }, [PAGE, OTHER])).toEqual(
      new Set([PAGE])
    )
    expect(pagesWholeIn(design, { pages: { [PAGE]: false } }, [PAGE])).toEqual(new Set())
    // Sections without any text: nothing to translate
    expect(pagesWholeIn(design, { pages: {} }, [PAGE])).toEqual(new Set([PAGE]))
  })

  it("is never whole with its text in an older entry's slot, unless a text section holds it", () => {
    const legacy: PageDesign = { document: doc, text_at: { [PAGE]: 0 } }
    expect(pagesWholeIn(legacy, { pages: { [PAGE]: true } }, [PAGE])).toEqual(new Set())
    const converted = {
      document: {
        ...doc,
        pages: [{ page_id: PAGE, sections: [{ id: "p1", type: "rich_text" }] }],
      },
      text_at: { [PAGE]: 0 },
    } as unknown as PageDesign
    expect(pagesWholeIn(converted, { pages: { [PAGE]: true } }, [PAGE])).toEqual(new Set([PAGE]))
  })

  it("reads the published design and the language's texts", async () => {
    jest.mocked(layoutEdition).mockResolvedValue({ published: true } as never)
    jest.mocked(publishedRead).mockResolvedValue(design)
    textsAre(english)
    expect(await pagesWholeInDesign(container, [PAGE, OTHER], "en")).toEqual(new Set([PAGE]))
    textsAre({})
    expect(await pagesWholeInDesign(container, [PAGE], "en")).toEqual(new Set())
  })

  it("has no whole page before a design is published, nor asks for none", async () => {
    jest.mocked(layoutEdition).mockResolvedValue(null)
    expect(await pagesWholeInDesign(container, [PAGE], "en")).toEqual(new Set())
    expect(await pagesWholeInDesign(container, [], "en")).toEqual(new Set())
    expect(publishedLayoutTexts).not.toHaveBeenCalled()
  })
})

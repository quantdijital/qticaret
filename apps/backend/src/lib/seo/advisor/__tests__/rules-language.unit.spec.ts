import { textsOf } from "../../../../workflows/seo/advisor/facts-language"
import { assess, findIssues } from "../engine"
import { languageSerpTitle, turkishLeftovers } from "../rules-language"
import type { AdvisorFacts, LanguageFacts } from "../types"

jest.mock("../../../../workflows/seo/payload-sources", () => ({ shopOf: jest.fn() }))

const post = (languages?: LanguageFacts[]): AdvisorFacts => ({
  kind: "post",
  name: "Bıçak bakımı",
  handle: "bicak-bakimi",
  title: "Bıçak Bakımı: Keskin Kalması İçin 7 Öneri | Demo",
  titleIsOwn: false,
  description: "",
  descriptionIsOwn: false,
  body: "",
  bodyHtml: "",
  focusKeyword: null,
  duplicates: { title: 0, description: 0 },
  noindex: false,
  ...(languages ? { languages } : {}),
})

const english = (overrides: Partial<LanguageFacts> = {}): LanguageFacts => ({
  locale: "en",
  translated: true,
  hasPath: true,
  title: "Knife Care: 7 Tips to Keep an Edge",
  serpTitle: languageSerpTitle("Knife Care: 7 Tips to Keep an Edge", "Demo"),
  duplicateTitles: 0,
  turkishWords: [],
  ...overrides,
})

const languageIds = (facts: AdvisorFacts) =>
  findIssues(facts)
    .map((issue) => issue.ruleId)
    .filter((id) => id.includes("LANG"))

describe("the advisor per language (docs/14 §3.11, docs/24 C8)", () => {
  it("adds nothing, and scores the same, on a Turkish-only shop", () => {
    expect(languageIds(post())).toEqual([])
    expect(assess(post([english()])).score).toBe(assess(post()).score)
  })

  it("names a missing translation or address (A-LANG-01)", () => {
    expect(findIssues(post([english({ translated: false, title: null })]))).toContainEqual(
      expect.objectContaining({
        ruleId: "A-LANG-01",
        params: { locale: "en", missing: "text" },
      })
    )
    expect(findIssues(post([english({ hasPath: false })]))).toContainEqual(
      expect.objectContaining({ ruleId: "A-LANG-01", params: { locale: "en", missing: "path" } })
    )
  })

  it("does not judge a kind whose texts have no language rows yet", () => {
    expect(languageIds(post([english({ translated: null, hasPath: false })]))).toEqual([])
  })

  it("measures the language's title as its search result shows it (A-LANG-02)", () => {
    const short = english({ title: "Care", serpTitle: languageSerpTitle("Care", "Demo") })
    expect(languageIds(post([short]))).toEqual(["A-LANG-02"])
    const long = "Knife Care and Sharpening: Every Step From Whetstone to Leather Strop"
    expect(languageIds(post([english({ title: long, serpTitle: long })]))).toEqual(["A-LANG-02"])
  })

  it("counts duplicates within the language only (A-LANG-03)", () => {
    expect(findIssues(post([english({ duplicateTitles: 2 })]))).toContainEqual(
      expect.objectContaining({ ruleId: "A-LANG-03", params: { locale: "en", count: 2 } })
    )
  })

  it("flags Turkish left on the English page (A-LANG-04, K22)", () => {
    const facts = post([english({ turkishWords: ["bakımı", "Bıçak"] })])
    expect(findIssues(facts)[0]).toMatchObject({
      ruleId: "A-LANG-04",
      severity: "high",
      params: { locale: "en", words: "bakımı, Bıçak" },
    })
  })

  it("leaves a missing version's other checks out", () => {
    const missing = english({ translated: false, duplicateTitles: 3, turkishWords: ["şey"] })
    expect(languageIds(post([missing]))).toEqual(["A-LANG-01"])
  })
})

describe("Turkish leftovers", () => {
  it("finds words with a Turkish-only letter, once each, a few at most", () => {
    expect(turkishLeftovers(["Knife care", "Café crème, Zürich"])).toEqual([])
    expect(turkishLeftovers(["Keskin bıçak bakımı", "bıçak İzmir'de şişe"], 3)).toEqual([
      "bıçak",
      "bakımı",
      "İzmir'de",
    ])
  })

  it("reads a rich document's text leaves", () => {
    const doc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Çelik ağırlığı" }] }],
    }
    expect(textsOf(doc)).toEqual(["Çelik ağırlığı"])
    expect(turkishLeftovers(textsOf(doc))).toEqual(["ağırlığı"])
  })
})

import {
  bodyHasContent,
  contentIn,
  contentLocaleFor,
  readyLocales,
  translationReady,
  translationsOf,
} from "../languages"
import { languageBreakdown } from "../language-report"

const DOC = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }],
}
const EN = { subject: "Winter sale", preheader: "Up to 40%", body: DOC }

const campaign = (more: Record<string, unknown> = {}) => ({
  channel: "email" as const,
  subject: "Kış indirimi",
  preheader: "Yüzde 40'a varan",
  body: DOC,
  sms_text: null,
  translations: { en: EN },
  untranslated: "skip",
  ...more,
})

describe("a campaign in its recipients' languages (docs/27 M3)", () => {
  it("gives a recipient their language's content when it is whole", () => {
    expect(contentLocaleFor(campaign(), "en")).toBe("en")
    expect(contentIn(campaign(), "en")).toMatchObject({
      subject: "Winter sale",
      preheader: "Up to 40%",
    })
    expect(contentIn(campaign(), "tr").subject).toBe("Kış indirimi")
  })

  it("leaves out one whose language it lacks, unless it sends the Turkish", () => {
    const none = campaign({ translations: null })
    expect(contentLocaleFor(none, "en")).toBeNull()
    expect(contentLocaleFor({ ...none, untranslated: "source" }, "en")).toBe("tr")
    expect(contentLocaleFor(none, "tr")).toBe("tr")
  })

  it("counts a half-written language as missing", () => {
    const half = campaign({
      translations: { en: { subject: "Sale", preheader: null, body: null } },
    })
    expect(translationReady(translationsOf(half.translations).en)).toBe(false)
    expect(contentLocaleFor(half, "en")).toBeNull()
    expect(readyLocales(half)).toEqual(["tr"])
    expect(readyLocales(campaign())).toEqual(["tr", "en"])
  })

  it("holds a text to the same rule: its own language's text, else the campaign's choice", () => {
    const sms = campaign({ channel: "sms", translations: null })
    expect(contentLocaleFor(sms, "en")).toBeNull()
    expect(contentLocaleFor({ ...sms, untranslated: "source" }, "en")).toBe("tr")
    const english = campaign({ channel: "sms", translations: { en: { sms: "Winter sale" } } })
    expect(contentLocaleFor(english, "en")).toBe("en")
    expect(readyLocales(english)).toEqual(["tr", "en"])
    expect(readyLocales(campaign({ channel: "sms" }))).toEqual(["tr"])
    expect(contentIn({ ...english, sms_text: "Kış indirimi" }, "en").sms_text).toBe("Winter sale")
  })

  it("reads stored translations defensively: unknown languages and Turkish are dropped", () => {
    expect(translationsOf({ tr: EN, de: EN, en: { subject: 3 } })).toEqual({
      en: { subject: null, preheader: null, body: null, sms: null },
    })
    expect(translationsOf(["en"])).toEqual({})
    expect(bodyHasContent({ type: "doc", content: [] })).toBe(false)
  })

  it("breaks the report down by language, Turkish first", () => {
    expect(
      languageBreakdown([
        { locale: "en", status: "sent", count: 3 },
        { locale: "en", status: "skipped", count: 2 },
        { locale: "tr", status: "sent", count: 10 },
        { locale: "tr", status: "failed", count: 1 },
      ])
    ).toEqual([
      { locale: "tr", targeted: 11, sent: 10, pending: 0, failed: 1, skipped: 0 },
      { locale: "en", targeted: 5, sent: 3, pending: 0, failed: 0, skipped: 2 },
    ])
  })
})

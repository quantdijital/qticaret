import { programInLanguage, programTextsOf } from "../../booking/program-language"
import type { ProgramType } from "../../booking/program"
import { TRANSLATION_MODELS, translationCompleteness } from "../index"

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

describe("TRANSLATION_MODELS (C4 part 2)", () => {
  it("a pop-up needs its button only where the Turkish one has it", () => {
    const spec = TRANSLATION_MODELS.popup
    // A newsletter pop-up: a submit label, never a link
    const newsletter = { title: "Bülten", body: null, button_label: "Abone ol", button_href: null }
    expect(
      translationCompleteness(spec, newsletter, {
        title: "Newsletter",
        button_label: "Subscribe",
        translation_status: "approved",
      })
    ).toEqual({ required: 2, translated: 2, missing: [], complete: true })
    const linked = { ...newsletter, button_href: "/kampanya" }
    expect(
      translationCompleteness(spec, linked, {
        title: "Newsletter",
        button_label: "Shop",
        translation_status: "approved",
      }).missing
    ).toEqual(["button_href"])
  })

  it("a product's add-on texts never block its description", () => {
    expect(TRANSLATION_MODELS.product_extension.fields).toContain("addon_texts")
    expect(TRANSLATION_MODELS.product_extension.required).not.toContain("addon_texts")
  })

  it("only a booking's program is translated: no slots, prices or rules", () => {
    expect(TRANSLATION_MODELS.bookable.fields).toEqual(["program"])
  })
})

describe("programInLanguage", () => {
  const source: ProgramType = {
    unit: "day",
    steps: [
      {
        label: null,
        title: "Kapadokya",
        body: doc("Balon turu"),
        image: { url: "/media/balon.jpg", alt: "Balonlar" },
        tags: ["breakfast"],
      },
      { label: "Son gün", title: "Dönüş", body: null, image: null, tags: [] },
    ],
  } as ProgramType

  it("keeps the source's structure with the language's texts", () => {
    const texts = programTextsOf({
      steps: [
        { title: "Cappadocia", body: doc("Balloon ride"), image_alt: null },
        { label: "Last day", title: "Return" },
      ],
    })
    const program = programInLanguage(source, texts)
    expect(program?.steps[0]).toMatchObject({
      title: "Cappadocia",
      image: { url: "/media/balon.jpg", alt: null },
      tags: ["breakfast"],
    })
    expect(program?.steps[1]).toMatchObject({ label: "Last day", title: "Return", body: null })
    expect(JSON.stringify(program)).not.toMatch(/Kapadokya|Balon turu|Balonlar|Son gün|Dönüş/)
  })

  it("is none when the steps no longer match the Turkish program", () => {
    expect(programInLanguage(source, programTextsOf({ steps: [{ title: "Only one" }] }))).toBe(null)
    expect(programInLanguage(source, null)).toBe(null)
  })

  it("takes texts only: a picture's address or a tag in the body is refused", () => {
    expect(programTextsOf({ steps: [{ title: "x", image: { url: "/a.jpg" } }] })).toBe(null)
    expect(programTextsOf({ steps: [{ title: "x", tags: ["breakfast"] }] })).toBe(null)
  })
})

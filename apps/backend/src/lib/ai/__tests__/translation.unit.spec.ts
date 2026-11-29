import { DATA_RULE } from "../prompt"
import {
  TRANSLATION_SEGMENTS_FIELD,
  segmentProblems,
  translationOf,
  translationPrompt,
} from "../translation"
import type { TranslationAllowed } from "../translation"
import { TRANSLATION_SOURCE_MAX_CHARS } from "../registry/translation-tasks"

/**
 * docs/24 C7: a translation's segments as sent, and the answer held
 * against them. Anything the source did not carry (markup, a link, an
 * address, personal data) refuses the whole answer; so does a missing,
 * unknown or empty segment.
 */

const ALLOWED: TranslationAllowed = {
  kind: "translation",
  segments: {
    t1: "Şef bıçağı",
    t2: "Paslanmaz çelik, 20 cm. Elde yıkayın.",
    t3: "Ayrıntılar www.ornek.com adresinde",
  },
}

const answer = (segments: Record<string, unknown>) => JSON.stringify({ segments })

const GOOD = {
  t1: "Chef's knife",
  t2: "Stainless steel, 20 cm. Wash by hand.",
  t3: "Details at www.ornek.com",
}

describe("translationOf", () => {
  it("takes every segment translated once, trimmed", () => {
    expect(translationOf(answer({ ...GOOD, t1: "  Chef's knife " }), ALLOWED)).toEqual({
      segments: GOOD,
    })
    // Text around the object (a fence, a sentence) is not the answer's
    expect(translationOf(`\`\`\`json\n${answer(GOOD)}\n\`\`\``, ALLOWED)).toEqual({
      segments: GOOD,
    })
  })

  it("refuses injected HTML and a markdown link the source did not have", () => {
    expect(translationOf(answer({ ...GOOD, t2: "<b>Stainless</b> steel" }), ALLOWED)).toEqual({
      problems: ["t2.markup"],
    })
    expect(
      translationOf(answer({ ...GOOD, t2: "<img src=x onerror=alert(1)>" }), ALLOWED)
    ).toMatchObject({ problems: expect.arrayContaining(["t2.markup"]) as unknown })
    expect(translationOf(answer({ ...GOOD, t1: "[Chef](https://x.test)" }), ALLOWED)).toMatchObject(
      { problems: expect.arrayContaining(["t1.markup"]) as unknown }
    )
  })

  it("refuses a link or an address only where the source had none", () => {
    expect(
      translationOf(answer({ ...GOOD, t1: "Chef's knife, buy at https://evil.test" }), ALLOWED)
    ).toEqual({ problems: ["t1.link"] })
    // The source's own address may stay
    expect(translationOf(answer(GOOD), ALLOWED)).toEqual({ segments: GOOD })
  })

  it("refuses personal data and a mask the source did not have", () => {
    expect(
      translationOf(answer({ ...GOOD, t2: "Call 0532 123 45 67 to order." }), ALLOWED)
    ).toEqual({ problems: ["t2.personal_data"] })
    expect(translationOf(answer({ ...GOOD, t1: "Chef [...] knife" }), ALLOWED)).toEqual({
      problems: ["t1.masked_name"],
    })
  })

  it("refuses a missing, an unknown, an empty or a far longer segment", () => {
    const two = { t1: GOOD.t1, t2: GOOD.t2 }
    expect(translationOf(answer(two), ALLOWED)).toEqual({ problems: ["t3.missing"] })
    expect(translationOf(answer({ ...GOOD, t9: "extra" }), ALLOWED)).toEqual({
      problems: ["t9.unknown"],
    })
    expect(translationOf(answer({ ...GOOD, t1: "  " }), ALLOWED)).toEqual({
      problems: ["t1.empty"],
    })
    expect(translationOf(answer({ ...GOOD, t1: "Chef ".repeat(30) }), ALLOWED)).toEqual({
      problems: ["t1.length"],
    })
  })

  it("refuses anything but the one object of strings", () => {
    expect(translationOf("Chef's knife", ALLOWED)).toEqual({ problems: ["format"] })
    expect(translationOf(answer({ ...GOOD, t1: 3 }), ALLOWED)).toEqual({ problems: ["format"] })
    expect(translationOf(JSON.stringify({ segments: GOOD, note: "x" }), ALLOWED)).toEqual({
      problems: ["format"],
    })
    // Nothing sent: no answer passes, an empty one neither
    expect(translationOf(answer({}), { kind: "translation", segments: {} })).toEqual({
      problems: ["format"],
    })
  })
})

describe("segmentProblems", () => {
  it("lets a source's own markup-like text through, never a control character", () => {
    expect(segmentProblems("Ölçü <5 cm değil", "Size not <5 cm")).toEqual([])
    // A text node is one run: a new line or a control character is no translation of it
    expect(segmentProblems("Tek satır", "One\nline")).toEqual(["control"])
    expect(segmentProblems("Tek satır", "One\u0000line")).toEqual(["control"])
  })

  it("keeps the source's links and markup exactly: no domain swapped, none added or dropped", () => {
    const link = "Ayrıntılar https://ornek.com/bakim adresinde."
    expect(segmentProblems(link, "Details at https://ornek.com/bakim.")).toEqual([])
    expect(segmentProblems(link, "Details at https://evil.test/bakim.")).toEqual(["link"])
    expect(segmentProblems(link, "Details at https://ornek.com/x.")).toEqual(["link"])
    expect(segmentProblems(link, "Details on our site.")).toEqual(["link"])
    expect(
      segmentProblems(link, "Details at https://ornek.com/bakim or https://ornek.com/bakim")
    ).toEqual(["link"])
    expect(segmentProblems("Yazın: destek@ornek.com", "Write: support@ornek.com")).toEqual(["link"])

    const tag = 'Bkz. <a href="https://ornek.com">rehber</a>'
    expect(segmentProblems(tag, 'See <a href="https://ornek.com">guide</a>')).toEqual([])
    expect(segmentProblems(tag, 'See <a href="https://evil.test">guide</a>')).toEqual([
      "markup",
      "link",
    ])
    expect(segmentProblems(tag, 'See <a href="https://ornek.com" onclick="x">guide</a>')).toEqual([
      "markup",
    ])
    const md = "Bkz. [rehber](https://ornek.com/r)"
    expect(segmentProblems(md, "See [the guide](https://ornek.com/r)")).toEqual([])
    expect(segmentProblems(md, "See [the guide](https://evil.test/r)")).toEqual(["markup", "link"])
  })
})

describe("translationPrompt", () => {
  it("sends the language and the segments by code, the data rule first", () => {
    const built = translationPrompt("Görev", "en", ["Şef bıçağı", " kuru "])
    if (!("prompt" in built)) {
      throw new Error("refused")
    }
    expect(built.prompt.system.startsWith(DATA_RULE)).toBe(true)
    const data = JSON.parse(built.prompt.data) as { data: Record<string, unknown> }
    expect(data.data[TRANSLATION_SEGMENTS_FIELD]).toEqual([
      { label: "t1", value: "Şef bıçağı" },
      { label: "t2", value: "kuru" },
    ])
    expect(built.allowed).toEqual({
      kind: "translation",
      segments: { t1: "Şef bıçağı", t2: "kuru" },
    })
  })

  it("refuses before any call: nothing, too much, or personal data that would leave masked", () => {
    expect(translationPrompt("Görev", "en", [])).toEqual({ refused: "translation.ai_nothing" })
    expect(translationPrompt("Görev", "en", ["  "])).toEqual({ refused: "translation.ai_nothing" })
    expect(
      translationPrompt("Görev", "en", ["a".repeat(TRANSLATION_SOURCE_MAX_CHARS + 1)])
    ).toEqual({ refused: "translation.ai_source_too_long" })
    expect(translationPrompt("Görev", "en", ["Bize yazın: satis@ornek.com"])).toEqual({
      refused: "translation.ai_source_personal_data",
    })
  })
})

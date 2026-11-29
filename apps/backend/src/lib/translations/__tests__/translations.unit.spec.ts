import { CATALOG_LOCALE, STOREFRONT_LOCALES } from "../../seo/locales"
import {
  TRANSLATION_LOCALES,
  TRANSLATION_MODELS,
  assertTransition,
  contentLocaleOf,
  isFilled,
  isPublishedStatus,
  isTranslatedField,
  isTranslationLocale,
  requireActor,
  statusAfterWrite,
  translationCompleteness,
  translationFieldsOf,
  translationLocaleOf,
} from "../index"
import type { TranslationModelSpec } from "../index"

const messageOf = (run: () => unknown): string | undefined => {
  try {
    run()
  } catch (error) {
    return (error as { safeMessage?: string }).safeMessage
  }
  return undefined
}

describe("translation languages (adr/0089 §8)", () => {
  it("are every storefront language but the default: one list", () => {
    expect(TRANSLATION_LOCALES).toEqual(STOREFRONT_LOCALES.filter((l) => l !== CATALOG_LOCALE))
    expect(TRANSLATION_LOCALES).toEqual(["en"])
  })

  it("take a target exactly as written", () => {
    expect(isTranslationLocale("en")).toBe(true)
    for (const value of ["EN", "en-US", "tr", "", null, 1]) {
      expect(isTranslationLocale(value)).toBe(false)
    }
    expect(translationLocaleOf("en")).toBe("en")
  })

  it("refuse the default language as a target, and unknown ones", () => {
    expect(messageOf(() => translationLocaleOf("tr"))).toBe("translation.locale_is_source")
    expect(messageOf(() => translationLocaleOf("de"))).toBe("translation.locale_invalid")
    expect(messageOf(() => translationLocaleOf(["en"]))).toBe("translation.locale_invalid")
  })

  it("read none or the default as the default language for admin reads and writes", () => {
    for (const value of [undefined, null, "", "tr"]) {
      expect(contentLocaleOf(value)).toBe("tr")
    }
    expect(contentLocaleOf("en")).toBe("en")
    expect(messageOf(() => contentLocaleOf("en-GB"))).toBe("translation.locale_invalid")
  })
})

describe("review states (K14)", () => {
  it("need every language write to name its actor: none never defaults to a person", () => {
    expect(requireActor("human")).toBe("human")
    expect(requireActor("ai")).toBe("ai")
    expect(() => requireActor(undefined)).toThrow("without an actor")
    expect(() => requireActor("robot" as never)).toThrow("without an actor")
  })

  it("leave the AI's text waiting for a person, also over an approved row", () => {
    expect(statusAfterWrite("ai")).toBe("pending_review")
    expect(statusAfterWrite("ai", "draft")).toBe("draft")
    expect(messageOf(() => statusAfterWrite("ai", "approved"))).toBe(
      "translation.ai_cannot_approve"
    )
  })

  it("approve a person's save unless they keep it back", () => {
    expect(statusAfterWrite("human")).toBe("approved")
    expect(statusAfterWrite("human", "draft")).toBe("draft")
    expect(statusAfterWrite("human", "pending_review")).toBe("pending_review")
  })

  it("let only a person approve; anyone may send a row back", () => {
    expect(() => {
      assertTransition("pending_review", "approved", "human")
    }).not.toThrow()
    expect(
      messageOf(() => {
        assertTransition("pending_review", "approved", "ai")
      })
    ).toBe("translation.ai_cannot_approve")
    expect(
      messageOf(() => {
        assertTransition("draft", "approved", "ai")
      })
    ).toBe("translation.ai_cannot_approve")
    expect(() => {
      assertTransition("approved", "pending_review", "ai")
    }).not.toThrow()
    expect(() => {
      assertTransition("approved", "draft", "human")
    }).not.toThrow()
  })

  it("publish approved rows only", () => {
    expect(isPublishedStatus("approved")).toBe(true)
    for (const status of ["draft", "pending_review", null, undefined] as const) {
      expect(isPublishedStatus(status)).toBe(false)
    }
  })
})

describe("isFilled", () => {
  it.each([
    ["text", "Knife", true],
    ["spaces", "   ", false],
    ["null", null, false],
    ["number", 0, true],
    ["empty list", [], false],
    ["list of blanks", ["", " "], false],
    ["list with text", ["", "Steel"], true],
    ["object with a value", { label: "Blade" }, true],
    ["object of blanks", { label: "" }, false],
  ])("%s", (_name, value, expected) => {
    expect(isFilled(value)).toBe(expected)
  })

  it("looks for a text node in a rich text document", () => {
    const doc = (text: string) => ({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    })
    expect(isFilled(doc("Forged steel"))).toBe(true)
    expect(isFilled(doc("  "))).toBe(false)
    expect(isFilled({ type: "doc", content: [{ type: "paragraph" }] })).toBe(false)
  })
})

describe("translation models", () => {
  it("keep the SEO overrides that read per language, none required", () => {
    expect(TRANSLATION_MODELS.seo_meta.fields).toEqual([
      "seo_title",
      "seo_description",
      "focus_keyword",
      "og_image_alt",
    ])
    expect(TRANSLATION_MODELS.seo_meta.required).toEqual([])
    expect(isTranslatedField("seo_meta", "seo_title")).toBe(true)
    for (const field of ["canonical_override", "robots_override", "og_image_override"]) {
      expect(isTranslatedField("seo_meta", field)).toBe(false)
    }
  })

  it("answer a row's translated fields only, null where it has none", () => {
    expect(
      translationFieldsOf("seo_meta", {
        seo_title: "Chef's knife",
        canonical_override: "/urun/sef-bicagi",
      })
    ).toEqual({
      seo_title: "Chef's knife",
      seo_description: null,
      focus_keyword: null,
      og_image_alt: null,
    })
    expect(translationFieldsOf("seo_meta", null)).toEqual({
      seo_title: null,
      seo_description: null,
      focus_keyword: null,
      og_image_alt: null,
    })
  })
})

describe("translationCompleteness (adr/0089 §3)", () => {
  const spec: TranslationModelSpec = {
    fields: ["title", "body", "excerpt"],
    required: ["title", "body"],
  }
  const source = { title: "Bıçak", body: "Dövme çelik.", excerpt: "Kısa" }

  it("needs every required field the source fills, approved", () => {
    expect(
      translationCompleteness(spec, source, {
        title: "Knife",
        body: "Forged steel.",
        translation_status: "approved",
      })
    ).toEqual({ required: 2, translated: 2, missing: [], complete: true })
  })

  it("names what is missing, in the model's order", () => {
    expect(
      translationCompleteness(spec, source, { body: " ", translation_status: "approved" })
    ).toEqual({ required: 2, translated: 0, missing: ["title", "body"], complete: false })
  })

  it("does not ask for a field the source leaves empty", () => {
    expect(
      translationCompleteness(
        spec,
        { title: "Bıçak", body: "" },
        { title: "Knife", translation_status: "approved" }
      )
    ).toEqual({ required: 1, translated: 1, missing: [], complete: true })
  })

  it("keeps an unapproved row incomplete however full (K14)", () => {
    const full = { title: "Knife", body: "Forged steel." }
    for (const status of ["draft", "pending_review"] as const) {
      expect(
        translationCompleteness(spec, source, { ...full, translation_status: status }).complete
      ).toBe(false)
    }
  })

  it("counts nothing translated without a row", () => {
    expect(translationCompleteness(spec, source, null)).toEqual({
      required: 2,
      translated: 0,
      missing: ["title", "body"],
      complete: false,
    })
  })

  it("is complete for a model with no required field once a row is approved", () => {
    expect(
      translationCompleteness(
        TRANSLATION_MODELS.seo_meta,
        { seo_title: "Bıçak" },
        {
          translation_status: "approved",
        }
      ).complete
    ).toBe(true)
  })
})

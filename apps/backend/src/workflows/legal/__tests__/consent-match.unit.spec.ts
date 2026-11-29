import { acceptedEntries, consentStands } from "../consent-match"
import type { LanguageRow, RequiredContract } from "../consent-match"

const required: RequiredContract[] = [
  { id: "ldoc_ds2", kind: "distance_sales", version: 2, body_hash: "h-ds" },
  { id: "ldoc_pi1", kind: "pre_information", version: 1, body_hash: "h-pi" },
]
const english = (sourceId: string, extra: Partial<LanguageRow> = {}): LanguageRow => ({
  id: `${sourceId}_en`,
  source_id: sourceId,
  locale: "en",
  translation_status: "approved",
  body_hash: `${sourceId}-en`,
  ...extra,
})
const rows = new Map(required.map((document) => [document.id, english(document.id)]))

/** docs/24 E1: a consent names the language of the text the shopper accepted. */
describe("what a consent records", () => {
  it("is the Turkish version, its language named, when shown in Turkish", () => {
    const entries = acceptedEntries(
      required,
      [
        { kind: "distance_sales", version: 2 },
        { kind: "pre_information", version: 1, locale: "tr" },
      ],
      new Map()
    )

    expect(entries).toEqual([
      {
        kind: "distance_sales",
        version: 2,
        document_id: "ldoc_ds2",
        body_hash: "h-ds",
        locale: "tr",
        source_id: null,
      },
      {
        kind: "pre_information",
        version: 1,
        document_id: "ldoc_pi1",
        body_hash: "h-pi",
        locale: "tr",
        source_id: null,
      },
    ])
  })

  it("is the English row, its Turkish version beside it, when shown in English", () => {
    const entries = acceptedEntries(
      required,
      [
        { kind: "distance_sales", version: 2, locale: "en", body_hash: "ldoc_ds2-en" },
        { kind: "pre_information", version: 1, locale: "en", body_hash: "ldoc_pi1-en" },
      ],
      rows
    )

    expect(entries?.[0]).toEqual({
      kind: "distance_sales",
      version: 2,
      document_id: "ldoc_ds2_en",
      body_hash: "ldoc_ds2-en",
      locale: "en",
      source_id: "ldoc_ds2",
    })
    expect(entries?.[1]?.locale).toBe("en")
  })

  it("is refused when the English row is missing, unapproved or another language's", () => {
    const sent = [
      { kind: "distance_sales", version: 2, locale: "en", body_hash: "ldoc_ds2-en" },
      { kind: "pre_information", version: 1 },
    ]
    const without = new Map<string, LanguageRow | null>([["ldoc_ds2", null]])
    const pending = new Map([
      ["ldoc_ds2", english("ldoc_ds2", { translation_status: "pending_review" })],
    ])
    const german = new Map([["ldoc_ds2", english("ldoc_ds2", { locale: "de" })]])

    expect(acceptedEntries(required, sent, without)).toBeNull()
    expect(acceptedEntries(required, sent, pending)).toBeNull()
    expect(acceptedEntries(required, sent, german)).toBeNull()
  })

  it("is refused when the English text shown is not the approved one now (or no hash came)", () => {
    const sent = (body_hash?: string) => [
      { kind: "distance_sales", version: 2, locale: "en", body_hash },
      { kind: "pre_information", version: 1 },
    ]
    // Approved again with other words since the checkout showed it
    const replaced = new Map([["ldoc_ds2", english("ldoc_ds2", { body_hash: "new-words" })]])

    expect(acceptedEntries(required, sent("ldoc_ds2-en"), rows)).not.toBeNull()
    expect(acceptedEntries(required, sent("ldoc_ds2-en"), replaced)).toBeNull()
    expect(acceptedEntries(required, sent(), rows)).toBeNull()
    const unhashed = new Map([["ldoc_ds2", english("ldoc_ds2", { body_hash: null })]])
    expect(acceptedEntries(required, sent(), unhashed)).toBeNull()
  })

  it("checks a Turkish text's hash only when sent: as before without one", () => {
    const sent = (body_hash?: string) => [
      { kind: "distance_sales", version: 2, body_hash },
      { kind: "pre_information", version: 1 },
    ]

    expect(acceptedEntries(required, sent(), rows)).not.toBeNull()
    expect(acceptedEntries(required, sent("h-ds"), rows)).not.toBeNull()
    expect(acceptedEntries(required, sent("other"), rows)).toBeNull()
  })

  it("is refused for an old version, a missing kind or a kind twice", () => {
    expect(
      acceptedEntries(
        required,
        [
          { kind: "distance_sales", version: 1 },
          { kind: "pre_information", version: 1 },
        ],
        rows
      )
    ).toBeNull()
    expect(acceptedEntries(required, [{ kind: "distance_sales", version: 2 }], rows)).toBeNull()
    expect(
      acceptedEntries(
        required,
        [
          { kind: "distance_sales", version: 2 },
          { kind: "distance_sales", version: 2 },
        ],
        rows
      )
    ).toBeNull()
  })
})

describe("whether a consent still stands", () => {
  const accepted =
    acceptedEntries(
      required,
      [
        { kind: "distance_sales", version: 2, locale: "en", body_hash: "ldoc_ds2-en" },
        { kind: "pre_information", version: 1 },
      ],
      rows
    ) ?? []
  const named = new Map([["ldoc_ds2_en", english("ldoc_ds2")]])

  it("does while the Turkish versions are in force and the English text is unchanged", () => {
    expect(consentStands(required, accepted, named)).toBe(true)
  })

  it("does for a consent recorded before languages (no locale, no source)", () => {
    const old = required.map(({ id, kind, version, body_hash }) => ({
      kind,
      version,
      document_id: id,
      body_hash,
    }))
    expect(consentStands(required, old, new Map())).toBe(true)
  })

  it("does not once the English text is approved again with other words, or withdrawn", () => {
    const changed = new Map([["ldoc_ds2_en", english("ldoc_ds2", { body_hash: "other" })]])
    const withdrawn = new Map([
      ["ldoc_ds2_en", english("ldoc_ds2", { translation_status: "draft" })],
    ])

    expect(consentStands(required, accepted, changed)).toBe(false)
    expect(consentStands(required, accepted, withdrawn)).toBe(false)
    expect(consentStands(required, accepted, new Map())).toBe(false)
  })

  it("does not once the Turkish text is published again", () => {
    const next = required.map((document) =>
      document.kind === "distance_sales" ? { ...document, id: "ldoc_ds3", version: 3 } : document
    )
    expect(consentStands(next, accepted, named)).toBe(false)
  })
})

import { attributeMapSchema, mappingIssues, mappingState, searchWords } from "../mapping"
import type { AttributeMap } from "../mapping"
import type { CategoryAttribute } from "../trendyol/catalog"

const attribute = (id: number, changes: Partial<CategoryAttribute> = {}): CategoryAttribute => ({
  id,
  name: `A${String(id)}`,
  required: false,
  allow_custom: false,
  varianter: false,
  slicer: false,
  values: [],
  ...changes,
})

const COLOR = attribute(47, {
  required: true,
  varianter: true,
  values: [
    { id: 1001, name: "Siyah" },
    { id: 1002, name: "Beyaz" },
  ],
})
const ORIGIN = attribute(1192, { required: true, values: [{ id: 2001, name: "TR" }] })
const MATERIAL = attribute(14, { allow_custom: true })
const ATTRIBUTES = [COLOR, ORIGIN, MATERIAL]

describe("a category mapping's attribute bindings", () => {
  it("lists the required attributes not bound yet", () => {
    const map: AttributeMap = {
      "47": { kind: "attribute", attribute_key: "renk", values: { siyah: 1001 } },
    }
    expect(mappingIssues(ATTRIBUTES, map)).toEqual({ missing: [1192], invalid: [] })
    expect(mappingState(ATTRIBUTES, map)).toBe("incomplete")
  })

  it("is complete when every required attribute is bound with known values", () => {
    const map: AttributeMap = {
      "47": { kind: "attribute", attribute_key: "renk", values: { siyah: 1001, beyaz: 1002 } },
      "1192": { kind: "fixed", value_id: 2001 },
      "14": { kind: "fixed", custom_value: "Paslanmaz çelik" },
    }
    expect(mappingIssues(ATTRIBUTES, map)).toEqual({ missing: [], invalid: [] })
    expect(mappingState(ATTRIBUTES, map)).toBe("complete")
  })

  it("refuses an attribute the category lacks, a value off the list and free text not allowed", () => {
    const map: AttributeMap = {
      "999": { kind: "fixed", value_id: 1 },
      "47": { kind: "attribute", attribute_key: "renk", values: { mor: 7777 } },
      "1192": { kind: "fixed", custom_value: "Türkiye" },
    }
    expect(mappingIssues(ATTRIBUTES, map).invalid).toEqual([
      { attribute_id: 47, problem: "unknown_value" },
      { attribute_id: 999, problem: "unknown_attribute" },
      { attribute_id: 1192, problem: "custom_not_allowed" },
    ])
  })

  it("takes any value id for an attribute without a list (Trendyol checks it)", () => {
    const map: AttributeMap = { "14": { kind: "fixed", value_id: 55 } }
    expect(mappingIssues([MATERIAL], map).invalid).toEqual([])
  })

  it("reads as not known until the category's attributes are read", () => {
    expect(mappingState(null, {})).toBe("attributes_unknown")
  })

  it("parses only well-formed maps", () => {
    expect(
      attributeMapSchema.safeParse({ "47": { kind: "fixed", value_id: 1, custom_value: "x" } })
        .success
    ).toBe(false)
    expect(attributeMapSchema.safeParse({ "47": { kind: "fixed" } }).success).toBe(false)
    expect(attributeMapSchema.safeParse({ abc: { kind: "fixed", value_id: 1 } }).success).toBe(
      false
    )
    expect(
      attributeMapSchema.safeParse({ "47": { kind: "attribute", attribute_key: "renk", x: 1 } })
        .success
    ).toBe(false)
    const parsed = attributeMapSchema.parse({
      "47": { kind: "attribute", attribute_key: " renk " },
    })
    expect(parsed).toEqual({ "47": { kind: "attribute", attribute_key: "renk", values: {} } })
  })

  it("splits a search into at most six lower-cased words, Turkish-aware", () => {
    expect(searchWords("  KADIN   Elbİse ")).toEqual(["kadın", "elbise"])
    expect(searchWords("a b c d e f g h")).toHaveLength(6)
    expect(searchWords("")).toEqual([])
  })
})

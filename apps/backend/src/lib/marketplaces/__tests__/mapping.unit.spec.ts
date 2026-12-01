import {
  MAX_BOUND_VALUES,
  attributeMapSchema,
  mappingIssues,
  mappingState,
  searchWords,
} from "../mapping"
import type { AttributeMap } from "../mapping"
import type { RemoteAttribute } from "../types"

const attribute = (id: string, changes: Partial<RemoteAttribute> = {}): RemoteAttribute => ({
  id,
  name: `A${id}`,
  required: false,
  allow_custom: false,
  varianter: false,
  slicer: false,
  values: [],
  ...changes,
})

const COLOR = attribute("47", {
  required: true,
  varianter: true,
  values: [
    { id: "1001", name: "Siyah" },
    { id: "1002", name: "Beyaz" },
  ],
})
const ORIGIN = attribute("1192", { required: true, values: [{ id: "2001", name: "TR" }] })
const MATERIAL = attribute("14", { allow_custom: true })
const ATTRIBUTES = [COLOR, ORIGIN, MATERIAL]

describe("a category mapping's attribute bindings", () => {
  it("lists the required attributes not bound yet", () => {
    const map: AttributeMap = {
      "47": { kind: "attribute", attribute_key: "renk", values: { siyah: "1001" } },
    }
    expect(mappingIssues(ATTRIBUTES, map)).toEqual({ missing: ["1192"], invalid: [] })
    expect(mappingState(ATTRIBUTES, map)).toBe("incomplete")
  })

  it("is complete when every required attribute is bound with known values", () => {
    const map: AttributeMap = {
      "47": { kind: "attribute", attribute_key: "renk", values: { siyah: "1001", beyaz: "1002" } },
      "1192": { kind: "fixed", value_id: "2001" },
      "14": { kind: "fixed", custom_value: "Paslanmaz çelik" },
    }
    expect(mappingIssues(ATTRIBUTES, map)).toEqual({ missing: [], invalid: [] })
    expect(mappingState(ATTRIBUTES, map)).toBe("complete")
  })

  it("refuses an attribute the category lacks, a value off the list and free text not allowed", () => {
    const map: AttributeMap = {
      "999": { kind: "fixed", value_id: "1" },
      "47": { kind: "attribute", attribute_key: "renk", values: { mor: "7777" } },
      "1192": { kind: "fixed", custom_value: "Türkiye" },
    }
    expect(mappingIssues(ATTRIBUTES, map).invalid).toEqual([
      { attribute_id: "47", problem: "unknown_value" },
      { attribute_id: "999", problem: "unknown_attribute" },
      { attribute_id: "1192", problem: "custom_not_allowed" },
    ])
  })

  it("takes any value id for an attribute without a list (Trendyol checks it)", () => {
    const map: AttributeMap = { "14": { kind: "fixed", value_id: "55" } }
    expect(mappingIssues([MATERIAL], map).invalid).toEqual([])
  })

  it("reads as not known until the category's attributes are read", () => {
    expect(mappingState(null, {})).toBe("attributes_unknown")
  })

  it("takes text ids, never a key that would reach the prototype", () => {
    const fixed = { kind: "fixed", value_id: "KNIFE_BLADE" }
    expect(attributeMapSchema.safeParse({ BLADE_TYPE: fixed }).success).toBe(true)
    // Refused or dropped, never set as the map's prototype
    const proto = attributeMapSchema.safeParse(
      JSON.parse(`{"__proto__": ${JSON.stringify(fixed)}}`)
    )
    if (proto.success) {
      expect(Object.getPrototypeOf(proto.data)).toBe(Object.prototype)
      expect(Object.keys(proto.data)).toEqual([])
    }
    expect(attributeMapSchema.safeParse({ "47": { kind: "fixed", value_id: 47 } }).success).toBe(
      false
    )
  })

  it("parses only well-formed maps", () => {
    expect(
      attributeMapSchema.safeParse({ "47": { kind: "fixed", value_id: "1", custom_value: "x" } })
        .success
    ).toBe(false)
    expect(attributeMapSchema.safeParse({ "47": { kind: "fixed" } }).success).toBe(false)
    expect(
      attributeMapSchema.safeParse({ "bad key": { kind: "fixed", value_id: "1" } }).success
    ).toBe(false)
    expect(
      attributeMapSchema.safeParse({ "47": { kind: "attribute", attribute_key: "renk", x: 1 } })
        .success
    ).toBe(false)
    const parsed = attributeMapSchema.parse({
      "47": { kind: "attribute", attribute_key: " renk " },
    })
    expect(parsed).toEqual({ "47": { kind: "attribute", attribute_key: "renk", values: {} } })
  })

  it("binds a variant option by its title, its kind said outright", () => {
    const parsed = attributeMapSchema.parse({
      "47": { kind: "option", option_title: " Renk ", values: { Siyah: "1001" } },
    })
    expect(parsed).toEqual({
      "47": { kind: "option", option_title: "Renk", values: { Siyah: "1001" } },
    })
    expect(mappingIssues([COLOR], parsed)).toEqual({ missing: [], invalid: [] })
    const offList: AttributeMap = {
      "47": { kind: "option", option_title: "Renk", values: { Mor: "7777" } },
    }
    expect(mappingIssues([COLOR], offList).invalid).toEqual([
      { attribute_id: "47", problem: "unknown_value" },
    ])
    // An option binding names an option, not an attribute key, and no binding goes without a kind
    expect(
      attributeMapSchema.safeParse({ "47": { kind: "option", attribute_key: "renk" } }).success
    ).toBe(false)
    expect(attributeMapSchema.safeParse({ "47": { attribute_key: "renk" } }).success).toBe(false)
  })

  it("maps at most 1000 of our values in one binding (security review D2)", () => {
    const values = (count: number) =>
      Object.fromEntries(Array.from({ length: count }, (_, index) => [`v${String(index)}`, "1"]))
    const bound = (count: number) =>
      attributeMapSchema.safeParse({
        "47": { kind: "attribute", attribute_key: "renk", values: values(count) },
      }).success
    expect([bound(MAX_BOUND_VALUES), bound(MAX_BOUND_VALUES + 1)]).toEqual([true, false])
  })

  it("splits a search into at most six lower-cased words, Turkish-aware", () => {
    expect(searchWords("  KADIN   Elbİse ")).toEqual(["kadın", "elbise"])
    expect(searchWords("a b c d e f g h")).toHaveLength(6)
    expect(searchWords("")).toEqual([])
  })
})

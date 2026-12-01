import { describe, expect, it } from "vitest"
import type { AttributeTemplate } from "@/features/attributes/types"
import type { MarketplaceAttribute } from "./api"
import { trendyolFormSchema, trendyolSaveBody, trendyolSecretsRequired } from "./account"
import type { TrendyolAccount } from "./account"
import {
  attributeMapOf,
  bindingKey,
  bindingsOf,
  emptyBinding,
  missingRequired,
  ourAttributesOf,
  sourcesFor,
} from "./mapping"

const attribute = (
  id: string,
  changes: Partial<MarketplaceAttribute> = {}
): MarketplaceAttribute => ({
  id,
  name: `A${id}`,
  required: false,
  allow_custom: false,
  varianter: false,
  slicer: false,
  values: [],
  ...changes,
})

const COLOR = attribute("47", { required: true, values: [{ id: "1001", name: "Siyah" }] })
const ORIGIN = attribute("1192", { required: true, values: [{ id: "2001", name: "TR" }] })
const MATERIAL = attribute("14", { allow_custom: true })

describe("the mapping form", () => {
  it("turns bindings into the API's map, leaving unset ones and empty pairs out", () => {
    const map = attributeMapOf({
      [bindingKey("47")]: {
        ...emptyBinding(),
        source: "attribute",
        attribute_key: " renk ",
        values: { siyah: "1001", beyaz: "" },
      },
      [bindingKey("1192")]: { ...emptyBinding(), source: "fixed", value_id: "2001" },
      [bindingKey("14")]: { ...emptyBinding(), source: "custom", custom_value: "  " },
      [bindingKey("5")]: emptyBinding(),
    })
    expect(map).toEqual({
      "47": { kind: "attribute", attribute_key: "renk", values: { siyah: "1001" } },
      "1192": { kind: "fixed", value_id: "2001" },
    })
  })

  it("reads a saved map back as the same bindings", () => {
    const saved = {
      "47": { kind: "attribute" as const, attribute_key: "renk", values: { siyah: "1001" } },
      "1192": { kind: "fixed" as const, value_id: "2001" },
      "14": { kind: "fixed" as const, custom_value: "Pamuk" },
    }
    expect(attributeMapOf(bindingsOf(saved))).toEqual(saved)
  })

  it("reads and writes a variant option binding by its title, offering it only when kept", () => {
    const saved = {
      "47": { kind: "option" as const, option_title: "Beden", values: { S: "3001" } },
    }
    const bindings = bindingsOf(saved)
    expect(bindings[bindingKey("47")]).toMatchObject({ source: "option", option_title: "Beden" })
    expect(attributeMapOf(bindings)).toEqual(saved)
    expect(sourcesFor(COLOR, "option")).toEqual(["none", "attribute", "option", "fixed"])
    expect(sourcesFor(COLOR, "attribute")).not.toContain("option")
  })

  it("keeps a marketplace's text ids as they are (an Amazon attribute, a word value)", () => {
    const saved = { BLADE_TYPE: { kind: "fixed" as const, value_id: "KNIFE_FIXED" } }
    expect(attributeMapOf(bindingsOf(saved))).toEqual(saved)
  })

  it("names the required attributes left unbound", () => {
    const bindings = {
      [bindingKey("47")]: { ...emptyBinding(), source: "fixed" as const, value_id: "1001" },
    }
    expect(missingRequired([COLOR, ORIGIN, MATERIAL], bindings)).toEqual(["1192"])
  })

  it("offers free text only where Trendyol takes it, a fixed value only with a list", () => {
    expect(sourcesFor(COLOR)).toEqual(["none", "attribute", "fixed"])
    expect(sourcesFor(MATERIAL)).toEqual(["none", "attribute", "custom"])
  })

  it("lists our attributes once per key, by label", () => {
    const template = (definitions: { key: string; label: string }[]) =>
      ({
        definitions: definitions.map((each) => ({ ...each, options: null })),
      }) as unknown as AttributeTemplate
    expect(
      ourAttributesOf([
        template([{ key: "renk", label: "Renk" }]),
        template([
          { key: "renk", label: "Renk 2" },
          { key: "malzeme", label: "Malzeme" },
        ]),
      ]).map((each) => each.label)
    ).toEqual(["Malzeme", "Renk"])
  })
})

describe("the Trendyol account form", () => {
  const stored = {
    provider: "trendyol",
    state: "connected",
    settings: { seller_id: "123456", test_mode: false },
    secrets: { api_key: true, api_secret: true },
    secrets_version: 1,
    verified_at: null,
    updated_at: null,
  } satisfies TrendyolAccount

  it("asks for both secrets again when the seller or the mode changes", () => {
    expect(trendyolSecretsRequired(stored, { seller_id: "123456", test_mode: false })).toBe(false)
    expect(trendyolSecretsRequired(stored, { seller_id: "654321", test_mode: false })).toBe(true)
    expect(trendyolSecretsRequired(stored, { seller_id: "123456", test_mode: true })).toBe(true)
    expect(trendyolSecretsRequired(undefined, { seller_id: "1", test_mode: false })).toBe(true)
  })

  it("refuses a seller number with letters and a key with a colon", () => {
    const schema = trendyolFormSchema(undefined)
    expect(
      schema.safeParse({ seller_id: "12a", api_key: "", api_secret: "", test_mode: false }).success
    ).toBe(false)
    expect(
      schema.safeParse({
        seller_id: "123",
        api_key: "abcd:efghij",
        api_secret: "secret-secret",
        test_mode: false,
      }).success
    ).toBe(false)
  })

  it("sends only the secrets typed", () => {
    expect(
      trendyolSaveBody({ seller_id: " 123 ", api_key: "", api_secret: "", test_mode: false })
    ).toEqual({ settings: { seller_id: "123", test_mode: false } })
  })
})

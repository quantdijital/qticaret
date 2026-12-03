import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { readProductBoard } from "../../../../api/admin/product-board/read"
import {
  MAX_CHOICES,
  choiceLabel,
  choicesLine,
  offerChoices,
  withChoices,
} from "../../../../lib/ai/chat/actions/choices"
import type { Choice } from "../../../../lib/ai/chat/actions/choices"
import { asServerNotes } from "../../../../lib/ai/chat/history"
import { nameOf, sameTitles, scopeLine } from "../ambiguity"
import { resolveProducts } from "../targets"

/**
 * adr/0093 Ek "Belirsiz adlar": a name that fits more than one record is
 * never picked by the server; it comes back `ambiguous` with each
 * candidate and what tells them apart, offered to the person as buttons.
 */

jest.mock("../../../../links/product-brand", () => ({
  __esModule: true,
  default: { entryPoint: "product_brand" },
}))
jest.mock("../../../../api/admin/product-board/read", () => ({ readProductBoard: jest.fn() }))

const board = readProductBoard as unknown as jest.Mock

const CAT_A = "pcat_01JCAKIAAAAAAAAAAAAAAAAAAA"
const CAT_B = "pcat_01JCAKIBBBBBBBBBBBBBBBBBBB"
const COL = "pcol_01JCAKICCCCCCCCCCCCCCCCCCC"

/** Records by entity, brands from their module, product counts by the board and the query. */
function containerOf(answers: Record<string, unknown[]>, counts: Record<string, number> = {}) {
  const graph = jest.fn((request: { entity: string; filters?: Record<string, unknown> }) => {
    if (request.entity === "product") {
      const id = /p(?:col|tag)_[0-9A-Z]+/.exec(JSON.stringify(request.filters ?? {}))?.[0] ?? ""
      return Promise.resolve({ data: [], metadata: { count: counts[id] ?? 0 } })
    }
    const data = answers[request.entity] ?? []
    return Promise.resolve({ data, metadata: { count: data.length } })
  })
  const brands = { listBrands: jest.fn(() => Promise.resolve(answers["brand"] ?? [])) }
  board.mockImplementation((_container: unknown, query: Record<string, string | undefined>) =>
    Promise.resolve({
      ids: [],
      count: counts[query["category_id"] ?? query["brand_id"] ?? ""] ?? 0,
    })
  )
  return {
    resolve: (key: string) => (key === ContainerRegistrationKeys.QUERY ? { graph } : brands),
  } as unknown as MedusaContainer
}

beforeEach(() => {
  board.mockReset()
})

describe("a name that fits one record of its kind", () => {
  it("is taken, by name (letter case aside) or by the id a choice gave", async () => {
    const container = containerOf({ product_category: [{ id: CAT_A, name: "Çakı" }] })

    expect(await nameOf(container, "category", "ÇAKI")).toEqual({
      ok: true,
      named: { id: CAT_A, label: "Çakı" },
    })
    expect(await nameOf(container, "category", CAT_A)).toMatchObject({ ok: true })
    expect(await nameOf(container, "category", CAT_B)).toMatchObject({
      ok: false,
      error: "category_not_found",
    })
    expect(await nameOf(container, "category", "Balta")).toMatchObject({
      ok: false,
      error: "category_not_found",
    })
  })

  it("names the kind and its products on the card's scope line", async () => {
    const container = containerOf({}, { [CAT_A]: 42 })

    expect(await scopeLine(container, "category", { id: CAT_A, label: "Çakı" }, "tr")).toBe(
      "Kategori: Çakı (42 ürün)"
    )
    expect(await scopeLine(container, "collection", { id: COL, label: "Yaz" }, "en")).toBe(
      "Collection: Yaz (0 products)"
    )
  })
})

describe("a name that fits several records", () => {
  it("within a kind: refused as ambiguous, each told apart by products and parent", async () => {
    const container = containerOf(
      {
        product_category: [
          { id: CAT_A, name: "Çakı", parent_category: { name: "Bıçaklar" } },
          { id: CAT_B, name: "Çakı", parent_category: null },
        ],
      },
      { [CAT_A]: 42, [CAT_B]: 3 }
    )

    const found = await nameOf(container, "category", "çakı")

    expect(found).toMatchObject({ ok: false, error: "ambiguous" })
    expect(!found.ok && found.choices).toEqual([
      { type: "category", id: CAT_A, name: "Çakı", detail: "42 ürün · Bıçaklar altında" },
      { type: "category", id: CAT_B, name: "Çakı", detail: "3 ürün" },
    ])
  })

  it("a part of several names: refused too, never the first one", async () => {
    const container = containerOf({
      product_category: [
        { id: CAT_A, name: "Av Bıçakları" },
        { id: CAT_B, name: "Mutfak Bıçakları" },
      ],
    })

    expect(await nameOf(container, "category", "bıçak")).toMatchObject({ error: "ambiguous" })
  })

  it("across kinds: a category and a collection of one name, for a product target", async () => {
    const container = containerOf(
      {
        product_category: [{ id: CAT_A, name: "Çakı" }],
        product_collection: [{ id: COL, title: "Çakı" }],
      },
      { [CAT_A]: 42, [COL]: 8 }
    )

    expect(await nameOf(container, "category", "Çakı")).toMatchObject({ ok: true })
    const found = await resolveProducts(container, { category: "Çakı" })

    expect(found).toMatchObject({ ok: false, error: "ambiguous" })
    const choices = (found as { choices: Choice[] }).choices
    expect(choices.map((choice) => choiceLabel(choice, "tr"))).toEqual([
      "Kategori: Çakı · 42 ürün",
      "Koleksiyon: Çakı · 8 ürün",
    ])
  })
})

describe("products that share a title", () => {
  const rows = [
    { id: "prod_1", title: "Av Bıçağı", status: "published", sku: "AB-1" },
    { id: "prod_2", title: "av bıçağı", status: "draft", sku: null },
    { id: "prod_3", title: "Çakı", status: "published", sku: "C-1" },
  ]

  it("are offered told apart by SKU and status; `only` when every one found shares it", () => {
    const twins = sameTitles(rows, "tr")

    expect(twins.only).toBe(false)
    expect(twins.choices.map((choice) => choiceLabel(choice, "tr"))).toEqual([
      "Ürün: Av Bıçağı · SKU AB-1 · Yayında",
      "Ürün: av bıçağı · Taslak",
    ])
    expect(sameTitles(rows.slice(0, 2), "en").only).toBe(true)
    expect(sameTitles(rows.slice(2), "tr")).toEqual({ only: false, choices: [] })
  })
})

describe("the choices under the reply", () => {
  const choice = (n: number): Choice => ({
    type: "category",
    id: `pcat_${String(n)}`,
    name: `Çakı (${String(n)})`,
    detail: `${String(n)} ürün`,
  })

  it("are kept only when there are several, at most six", () => {
    const turn = { choices: [] as Choice[] }
    offerChoices(turn, [choice(1)])
    expect(turn.choices).toEqual([])
    offerChoices(
      turn,
      Array.from({ length: 9 }, (_, n) => choice(n))
    )
    expect(turn.choices).toHaveLength(MAX_CHOICES)
  })

  it("take the follow-up questions' place and leave a note naming each line's id", () => {
    const offered = withChoices(
      { text: "Hangisini kastettiniz?" },
      { choices: [choice(1), choice(2)], suggestions: ["Başka?"] },
      "tr"
    )

    expect(offered.suggestions).toEqual([
      "Kategori: Çakı (1) · 1 ürün",
      "Kategori: Çakı (2) · 2 ürün",
    ])
    expect(offered.context.text).toBe(
      "Hangisini kastettiniz?\n[choices offered: Kategori: Çakı 1 · 1 ürün = pcat_1 | Kategori: Çakı 2 · 2 ürün = pcat_2]"
    )
    // Without choices, as they were
    expect(withChoices({ text: "x" }, { choices: [], suggestions: ["a"] }, "tr")).toEqual({
      context: { text: "x" },
      suggestions: ["a"],
    })
  })

  it("pass the follow-up questions' gate: a label carrying a link is dropped (PR #697 review D4)", () => {
    const planted: Choice = { ...choice(3), id: "pcat_3", name: "Çakı www.example.com" }

    const offered = withChoices(
      { text: "Hangisi?" },
      { choices: [choice(1), choice(2), planted], suggestions: [] },
      "tr"
    )

    expect(offered.suggestions).toEqual([
      "Kategori: Çakı (1) · 1 ürün",
      "Kategori: Çakı (2) · 2 ürün",
    ])
    expect(offered.context.text).not.toContain("pcat_3")
    // One left of two: no choice offered, the model's own questions stay
    expect(
      withChoices({ text: "x" }, { choices: [choice(1), planted], suggestions: ["a"] }, "tr")
    ).toEqual({ context: { text: "x" }, suggestions: ["a"] })
  })

  it("are read back by the model's later turns as a server note", () => {
    const line = choicesLine([choice(1), choice(2)], "en")

    expect(asServerNotes(line)).toBe(
      "(Server note: these choices were offered as buttons, each line = its id: Category: Çakı 1 · 1 ürün = pcat_1 | Category: Çakı 2 · 2 ürün = pcat_2. When the person picks one, use its id.)"
    )
  })
})

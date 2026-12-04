import { RevertPart, contentOf, nearestSame, revertParts } from "../kinds/menu-revert"
import type { MenuLink, MenuNode, MenuState } from "../kinds/menu-ops"

// The menu's parts read no record: the product-brand link stands in, as in menu-edit's spec
jest.mock("../../../../links/product-brand", () => ({
  __esModule: true,
  default: { entryPoint: "product_brand" },
}))

/**
 * `menus.edit`'s return with two same links in a list (PR #701 follow-up):
 * the one the action added goes, the nearest to where it was put, not the
 * first one met.
 */

const link = (url: string, label: string | null, id: string | null = null): MenuLink => ({
  id,
  kind: "url",
  target: null,
  url,
  label,
  name: null,
  shown: label ?? url,
})

const node = (each: MenuLink, children: MenuLink[] = []): MenuNode => ({ ...each, children })

const menu = (items: MenuNode[]): MenuState => ({
  id: "smenu_1",
  title: "Ana menü",
  location: "main",
  rank: 0,
  items,
})

const SALE = link("https://ornek.com/indirim", "İndirim")
const OTHER = link("https://ornek.com/yeni", "Yeni")

describe("nearestSame", () => {
  const list = [SALE, OTHER, SALE, OTHER, SALE]

  it("takes the same link nearest to the place kept", () => {
    expect(nearestSame(list, contentOf(SALE), 4)).toBe(4)
    expect(nearestSame(list, contentOf(SALE), 3)).toBe(2)
    expect(nearestSame(list, contentOf(SALE), 1)).toBe(0)
  })

  it("equally near: the earlier; no place kept: the first; none: -1", () => {
    expect(nearestSame([SALE, OTHER, SALE], contentOf(SALE), 1)).toBe(0)
    expect(nearestSame(list, contentOf(SALE), undefined)).toBe(0)
    expect(nearestSame([OTHER], contentOf(SALE), 0)).toBe(-1)
  })
})

describe("revertParts with a same link already in the menu", () => {
  it("takes out the link added at the end, not the one that was there first", () => {
    const before = link("https://ornek.com/indirim", "İndirim", "smi_kept")
    const current = menu([node(before), node(OTHER), node({ ...SALE, id: "smi_added" })])
    const part = RevertPart.parse({ op: "added", link: contentOf(SALE), parent: null, at: 2 })
    const { after, done, skipped } = revertParts(current, [part])
    expect({ done, skipped }).toEqual({ done: 1, skipped: 0 })
    expect(after.items.map((each) => each.id)).toEqual(["smi_kept", null])
  })

  it("under a parent too: the sub-link nearest its place goes", () => {
    const parent = node(OTHER, [
      { ...SALE, id: "smi_a" },
      link("https://ornek.com/b", "B", "smi_b"),
      { ...SALE, id: "smi_c" },
    ])
    const part = RevertPart.parse({
      op: "added",
      link: contentOf(SALE),
      parent: contentOf(OTHER),
      at: 2,
    })
    const { after } = revertParts(menu([parent]), [part])
    expect(after.items[0]?.children.map((each) => each.id)).toEqual(["smi_a", "smi_b"])
  })

  it("a part kept before the place was recorded still takes the first", () => {
    const current = menu([node({ ...SALE, id: "smi_1" }), node({ ...SALE, id: "smi_2" })])
    const part = RevertPart.parse({ op: "added", link: contentOf(SALE), parent: null })
    expect(revertParts(current, [part]).after.items.map((each) => each.id)).toEqual(["smi_2"])
  })

  it("the nearest one given sub-links by hand is left, and the return counts it skipped", () => {
    const current = menu([node({ ...SALE, id: "smi_1" }), node({ ...SALE, id: "smi_2" }, [OTHER])])
    const part = RevertPart.parse({ op: "added", link: contentOf(SALE), parent: null, at: 1 })
    const { after, skipped } = revertParts(current, [part])
    expect(skipped).toBe(1)
    expect(after.items).toHaveLength(2)
  })
})

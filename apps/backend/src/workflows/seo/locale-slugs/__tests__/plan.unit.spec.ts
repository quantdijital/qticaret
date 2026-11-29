import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { CONTENT_MODULE } from "../../../../modules/content"
import { PLATFORM_SETTINGS_MODULE } from "../../../../modules/platform-settings"
import { URL_REGISTRY_MODULE } from "../../../../modules/url-registry"
import { ownerState } from "../../redirects/owners"
import { carriesOthers, planLocaleSlug } from "../plan"

jest.mock("../../redirects/owners", () => ({ ownerState: jest.fn() }))

interface Entry {
  locale: string
  path: string
  entity_type: string
  entity_id: string
  status: "active" | "reserved"
}

interface World {
  style?: { product: string; category: string; brand: string }
  categories?: { id: string; mpath: string }[]
  landings?: { id: string; category_id: string }[]
  entries?: Entry[]
}

const asList = (value: unknown): unknown[] | null =>
  value === undefined ? null : Array.isArray(value) ? value : [value]

const matches = (entry: Entry, filters: Record<string, unknown>): boolean =>
  Object.entries(filters).every(([key, wanted]) => {
    const list = asList(wanted)
    return list === null || list.includes(entry[key as keyof Entry])
  })

function containerWith(world: World): MedusaContainer {
  const entries = world.entries ?? []
  const modules: Record<string, unknown> = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: jest.fn(() => Promise.resolve({ data: world.categories ?? [] })),
    },
    [PLATFORM_SETTINGS_MODULE]: {
      getSection: jest.fn(() =>
        Promise.resolve({
          url_style: world.style ?? {
            product: "prefixed",
            category: "prefixed",
            brand: "prefixed",
          },
        })
      ),
    },
    [URL_REGISTRY_MODULE]: {
      listUrlEntries: jest.fn((filters: Record<string, unknown>) =>
        Promise.resolve(entries.filter((entry) => matches(entry, filters)))
      ),
    },
    [CONTENT_MODULE]: {
      listLandingPages: jest.fn((filters: Record<string, unknown>) =>
        Promise.resolve(
          (world.landings ?? []).filter((landing) =>
            Object.entries(filters).every(([key, wanted]) =>
              (asList(wanted) ?? []).includes(landing[key as "id" | "category_id"])
            )
          )
        )
      ),
    },
  }
  return { resolve: (key: string) => modules[key] } as unknown as MedusaContainer
}

const en = (entity_type: string, entity_id: string, path: string): Entry => ({
  locale: "en",
  path,
  entity_type,
  entity_id,
  status: "active",
})
const tr = (entity_type: string, entity_id: string, path: string): Entry => ({
  ...en(entity_type, entity_id, path),
  locale: "tr",
})

const reasonOf = async (run: Promise<unknown>): Promise<unknown> => {
  try {
    await run
  } catch (error) {
    return (error as { safeMessage?: string; message?: string }).safeMessage ?? String(error)
  }
  return "no error"
}

beforeEach(() => {
  jest.mocked(ownerState).mockResolvedValue({ kind: "live" })
})

const product = { entity_type: "product", entity_id: "prod_1" }

describe("planLocaleSlug (docs/24 §3 C3)", () => {
  it("builds a product's English path in the shop's style, keeping a 301 while it is live", async () => {
    const plan = await planLocaleSlug(containerWith({}), {
      ...product,
      locale: "en",
      slug: "chef-knife",
    })

    expect(plan).toEqual([
      {
        ...product,
        path: "/product/chef-knife",
        accepted: ["/product/chef-knife"],
        replaced: "reserve",
      },
    ])
  })

  it("gives the old path up for a record whose page was never public", async () => {
    jest.mocked(ownerState).mockResolvedValue({ kind: "hidden", successorId: null })
    const container = containerWith({ style: { product: "flat", category: "flat", brand: "flat" } })

    const [own] = await planLocaleSlug(container, { ...product, locale: "en", slug: "chef-knife" })

    expect(own).toMatchObject({ path: "/chef-knife", replaced: "free" })
  })

  it.each([
    ["tr", "chef-knife", "seo.locale_slug_unsupported"],
    ["de", "chef-knife", "seo.locale_slug_unsupported"],
    ["en", "Chef Knife", "seo.slug_invalid"],
    ["en", "2024", "seo.slug_invalid"],
    ["en", "a/b", "seo.slug_invalid"],
  ])("refuses locale %s with slug %s", async (locale, slug, reason) => {
    expect(await reasonOf(planLocaleSlug(containerWith({}), { ...product, locale, slug }))).toBe(
      reason
    )
  })

  it("never reads the Turkish slug as the English one", async () => {
    const container = containerWith({ entries: [tr("product", "prod_1", "/urun/sef-bicagi")] })

    const [own] = await planLocaleSlug(container, { ...product, locale: "en", slug: "chef-knife" })

    expect(own?.path).toBe("/product/chef-knife")
  })

  const tree = [
    { id: "pcat_root", mpath: "pcat_root" },
    { id: "pcat_mid", mpath: "pcat_root.pcat_mid" },
    { id: "pcat_leaf", mpath: "pcat_root.pcat_mid.pcat_leaf" },
  ]

  it("refuses a category whose parent has no English path (prefixed style)", async () => {
    const container = containerWith({ categories: tree })
    const input = {
      entity_type: "product_category",
      entity_id: "pcat_mid",
      locale: "en",
      slug: "knives",
    }

    expect(await reasonOf(planLocaleSlug(container, input))).toBe("seo.locale_parent_missing")
  })

  it("moves a renamed category's English subtree and landing pages with it, within English", async () => {
    const container = containerWith({
      categories: tree,
      landings: [{ id: "land_1", category_id: "pcat_leaf" }],
      entries: [
        en("product_category", "pcat_root", "/category/kitchen"),
        en("product_category", "pcat_mid", "/category/kitchen/knives"),
        en("product_category", "pcat_leaf", "/category/kitchen/knives/chef"),
        en("landing", "land_1", "/category/kitchen/knives/chef/stainless"),
        tr("product_category", "pcat_root", "/kategori/mutfak"),
      ],
    })

    const plan = await planLocaleSlug(container, {
      entity_type: "product_category",
      entity_id: "pcat_root",
      locale: "en",
      slug: "cookware",
    })

    expect(plan.map(({ entity_id, path }) => [entity_id, path])).toEqual([
      ["pcat_root", "/category/cookware"],
      ["pcat_mid", "/category/cookware/knives"],
      ["pcat_leaf", "/category/cookware/knives/chef"],
      ["land_1", "/category/cookware/knives/chef/stainless"],
    ])
  })

  it("moves only the landing pages in the flat style", async () => {
    const container = containerWith({
      style: { product: "flat", category: "flat", brand: "flat" },
      categories: tree,
      landings: [{ id: "land_1", category_id: "pcat_root" }],
      entries: [
        en("product_category", "pcat_root", "/kitchen"),
        en("product_category", "pcat_mid", "/knives"),
        en("landing", "land_1", "/kitchen/stainless"),
      ],
    })

    const plan = await planLocaleSlug(container, {
      entity_type: "product_category",
      entity_id: "pcat_root",
      locale: "en",
      slug: "cookware",
    })

    expect(plan.map(({ path }) => path)).toEqual(["/cookware", "/cookware/stainless"])
  })

  it("refuses a nested category tree under an English kept root", async () => {
    const container = containerWith({
      style: { product: "prefixed", category: "nested", brand: "prefixed" },
      categories: tree,
    })
    const input = {
      entity_type: "product_category",
      entity_id: "pcat_root",
      locale: "en",
      slug: "cart",
    }

    expect(await reasonOf(planLocaleSlug(container, input))).toBe("seo.path_reserved")
  })

  it("puts a landing page under its category's English path, or refuses without one", async () => {
    const world = { landings: [{ id: "land_1", category_id: "pcat_root" }] }
    const input = { entity_type: "landing", entity_id: "land_1", locale: "en", slug: "stainless" }

    expect(await reasonOf(planLocaleSlug(containerWith(world), input))).toBe(
      "seo.locale_parent_missing"
    )
    const plan = await planLocaleSlug(
      containerWith({
        ...world,
        entries: [en("product_category", "pcat_root", "/category/kitchen")],
      }),
      input
    )
    expect(plan[0]?.path).toBe("/category/kitchen/stainless")
  })
})

describe("carriesOthers", () => {
  it("tells a category whose English subtree or landing pages are built on it", async () => {
    const owner = { entity_type: "product_category", entity_id: "pcat_root" }
    const categories = [
      { id: "pcat_root", mpath: "pcat_root" },
      { id: "pcat_leaf", mpath: "pcat_root.pcat_leaf" },
    ]

    expect(await carriesOthers(containerWith({ categories }), owner, "en")).toBe(false)
    expect(
      await carriesOthers(
        containerWith({
          categories,
          entries: [en("product_category", "pcat_leaf", "/category/a/b")],
        }),
        owner,
        "en"
      )
    ).toBe(true)
    expect(await carriesOthers(containerWith({}), product, "en")).toBe(false)
  })
})

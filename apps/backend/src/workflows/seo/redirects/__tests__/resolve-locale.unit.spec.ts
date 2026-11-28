import type { MedusaContainer } from "@medusajs/framework/types"
import { SEO_REDIRECTS_MODULE } from "../../../../modules/seo-redirects"
import { URL_REGISTRY_MODULE } from "../../../../modules/url-registry"
import { activePathOf, ownerState } from "../owners"
import { resolveStorefrontPath } from "../resolve"

// The owner's state and its paths, and a live page's query, are their own
// modules' tests; here they only answer, and say which language they were asked in
jest.mock("../owners", () => ({
  ownerState: jest.fn(),
  activePathOf: jest.fn(),
  successorPath: jest.fn(),
}))
jest.mock("../../listing-resolution", () => ({
  pageWithQuery: jest.fn((_container: unknown, page: unknown) => Promise.resolve(page)),
  redirectThroughListing: jest.fn((_container: unknown, redirect: unknown) =>
    Promise.resolve(redirect)
  ),
}))

interface Entry {
  status: "active" | "reserved"
  entity_type: string
  entity_id: string
}

const product = (status: Entry["status"]): Entry => ({
  status,
  entity_type: "product",
  entity_id: "prod_1",
})

/** A registry, by `locale|path`; the rules hold nothing; one answer cache for every call. */
function containerWith(registry: Record<string, Entry>) {
  const cache = new Map<string, unknown>([["legacy|wordpress", false]])
  const resolvePath = jest.fn(({ locale, path }: { locale: string; path: string }) =>
    Promise.resolve(registry[`${locale}|${path}`] ?? null)
  )
  const redirects = {
    candidatesFor: jest.fn(() => Promise.resolve([])),
    patternRules: jest.fn(() => Promise.resolve([])),
    recordHit: jest.fn(),
    resolutionSlot: jest.fn((key: string) =>
      Promise.resolve({
        value: cache.get(key),
        keep: (value: unknown) => {
          cache.set(key, value)
        },
      })
    ),
  }
  const modules: Record<string, unknown> = {
    [URL_REGISTRY_MODULE]: { resolvePath },
    [SEO_REDIRECTS_MODULE]: redirects,
  }
  const container = {
    resolve: (key: string) => modules[key],
  } as unknown as MedusaContainer
  return { container, cache, resolvePath, redirects }
}

const ownerStateMock = jest.mocked(ownerState)
const activePathOfMock = jest.mocked(activePathOf)

beforeEach(() => {
  jest.clearAllMocks()
  ownerStateMock.mockResolvedValue({ kind: "live" })
})

describe("resolveStorefrontPath by language (docs/24 §3 B-4)", () => {
  it("reads a Turkish path in Turkish without a language, as before", async () => {
    const { container, resolvePath, redirects } = containerWith({ "tr|/bicak": product("active") })

    const answer = await resolveStorefrontPath(container, "/bicak", { cache: true })

    expect(answer).toMatchObject({ type: "entity", path: "/bicak", entity_id: "prod_1" })
    expect(resolvePath).toHaveBeenCalledWith({ locale: "tr", path: "/bicak" })
    expect(redirects.resolutionSlot).toHaveBeenCalledWith("tr|/bicak?")
  })

  it("finds nothing in English at a Turkish-only path, and follows no Turkish rule", async () => {
    const { container, resolvePath, redirects } = containerWith({ "tr|/bicak": product("active") })

    const answer = await resolveStorefrontPath(container, "/bicak", { cache: true, locale: "en" })

    expect(answer).toEqual({ type: "not_found", path: "/bicak" })
    expect(resolvePath).toHaveBeenCalledWith({ locale: "en", path: "/bicak" })
    expect(resolvePath).not.toHaveBeenCalledWith(expect.objectContaining({ locale: "tr" }))
    expect(redirects.candidatesFor).not.toHaveBeenCalled()
    expect(redirects.patternRules).not.toHaveBeenCalled()
  })

  it("keeps each language's answer apart in the cache", async () => {
    const { container, cache } = containerWith({ "tr|/bicak": product("active") })

    await resolveStorefrontPath(container, "/bicak", { cache: true, locale: "en" })
    const turkish = await resolveStorefrontPath(container, "/bicak", { cache: true })
    const english = await resolveStorefrontPath(container, "/bicak", { cache: true, locale: "en" })

    expect(turkish).toMatchObject({ type: "entity" })
    expect(english).toEqual({ type: "not_found", path: "/bicak" })
    expect([...cache.keys()].sort()).toEqual(["en|/bicak?", "legacy|wordpress", "tr|/bicak?"])
  })

  it("moves an English old path to the record's English path, never its Turkish one", async () => {
    const { container } = containerWith({ "en|/old-knife": product("reserved") })
    activePathOfMock.mockImplementation((_container, _owner, locale) =>
      Promise.resolve(locale === "en" ? "/knife" : "/bicak")
    )

    const answer = await resolveStorefrontPath(container, "/old-knife", { locale: "en" })

    expect(answer).toEqual({
      type: "redirect",
      path: "/old-knife",
      status: 301,
      location: "/knife",
    })
    expect(activePathOfMock).toHaveBeenCalledWith(container, product("reserved"), "en")
  })

  it("answers not found to a language the storefront does not serve, opening no cache entry", async () => {
    const { container, resolvePath, redirects } = containerWith({ "tr|/bicak": product("active") })

    const answer = await resolveStorefrontPath(container, "/bicak", { cache: true, locale: "de" })

    expect(answer).toEqual({ type: "not_found", path: null })
    expect(resolvePath).not.toHaveBeenCalled()
    expect(redirects.resolutionSlot).not.toHaveBeenCalled()
  })

  it("still asks the rules in Turkish when no page holds the path", async () => {
    const { container, redirects } = containerWith({})

    const answer = await resolveStorefrontPath(container, "/yok")

    expect(answer).toEqual({ type: "not_found", path: "/yok" })
    expect(redirects.candidatesFor).toHaveBeenCalledWith("/yok")
  })
})

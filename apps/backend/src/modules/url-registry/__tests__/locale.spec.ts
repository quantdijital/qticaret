import { moduleIntegrationTestRunner } from "@medusajs/test-utils"
import { URL_REGISTRY_MODULE } from ".."
import type UrlRegistryModuleService from "../service"

jest.setTimeout(120 * 1000)

const PRODUCT = { entity_type: "product", entity_id: "prod_1" }
const OTHER = { entity_type: "product", entity_id: "prod_2" }
const TURKISH = { locale: "tr", path: "/urun/sef-bicagi" }
const ENGLISH = { locale: "en", path: "/product/chef-knife" }
const RENAMED = { locale: "en", path: "/product/chefs-knife" }

const reasonOf = async (run: Promise<unknown>): Promise<unknown> => {
  try {
    await run
  } catch (error) {
    const fields = error as { safeMessage?: unknown; message?: unknown }
    return fields.safeMessage ?? fields.message
  }
  return "no error"
}

/**
 * A record's paths in another language (docs/24 §3 C3, §7 K11): a slug
 * change there moves within that language, the Turkish path untouched;
 * a path is unique within its language, and each language keeps its own
 * pages' roots.
 */
moduleIntegrationTestRunner<UrlRegistryModuleService>({
  moduleName: URL_REGISTRY_MODULE,
  resolve: "./src/modules/url-registry",
  testSuite: ({ service }) => {
    describe("paths in another language", () => {
      it("reserves the old English path on a change and leaves the Turkish one alone", async () => {
        await service.claimPath({ ...TURKISH, ...PRODUCT })
        await service.claimPath({ ...ENGLISH, ...PRODUCT })

        const claim = await service.claimPath({ ...RENAMED, ...PRODUCT })

        expect(claim.replacedPaths).toEqual([ENGLISH.path])
        expect(await service.resolvePath(ENGLISH)).toEqual({ ...PRODUCT, status: "reserved" })
        expect(await service.resolvePath(RENAMED)).toEqual({ ...PRODUCT, status: "active" })
        expect(await service.resolvePath(TURKISH)).toEqual({ ...PRODUCT, status: "active" })
      })

      it("undoes an English change without touching Turkish", async () => {
        await service.claimPath({ ...TURKISH, ...PRODUCT })
        await service.claimPath({ ...ENGLISH, ...PRODUCT })
        const claim = await service.claimPath({ ...RENAMED, ...PRODUCT })

        await service.unclaimPath(claim)

        expect(await service.resolvePath(ENGLISH)).toMatchObject({ status: "active" })
        expect(await service.resolvePath(RENAMED)).toBeNull()
        expect(await service.resolvePath(TURKISH)).toMatchObject({ status: "active" })
      })

      it("keeps a path unique within its language only", async () => {
        await service.claimPath({ ...ENGLISH, ...PRODUCT })

        expect(await reasonOf(service.claimPath({ ...ENGLISH, ...OTHER }))).toBe("seo.path_taken")
        const turkish = await service.claimPath({ locale: "tr", path: ENGLISH.path, ...OTHER })
        expect(turkish.entry.status).toBe("active")
      })

      it("frees an English path without touching the Turkish one", async () => {
        await service.claimPath({ ...TURKISH, ...PRODUCT })
        await service.claimPath({ ...ENGLISH, ...PRODUCT })

        expect(await service.freePath({ ...ENGLISH, ...PRODUCT })).toBe(true)

        expect(await service.resolvePath(ENGLISH)).toBeNull()
        expect(await service.resolvePath(TURKISH)).toMatchObject({ status: "active" })
      })

      it("refuses English system roots in English, not in Turkish", async () => {
        expect(await reasonOf(service.claimPath({ locale: "en", path: "/cart", ...PRODUCT }))).toBe(
          "seo.path_reserved"
        )
        expect(
          await reasonOf(service.claimPath({ locale: "tr", path: "/sepet", ...PRODUCT }))
        ).toBe("seo.path_reserved")
        const english = await service.claimPath({ locale: "en", path: "/sepet", ...OTHER })
        expect(english.entry.status).toBe("active")
      })
    })
  },
})

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(120 * 1000)

interface Manifest {
  name?: string
  short_name?: string
  start_url?: string
  scope?: string
  display?: string
  theme_color?: string
  icons?: { src: string; sizes: string }[]
}

/**
 * adr/0094 §2: the shop panel's web app manifest, read without a session
 * (a browser fetches a manifest without credentials): the shop's name and
 * colour on the platform's icons, nothing else of the shop.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient

    it("gives the shop's manifest without a session", async () => {
      const store = getContainer().resolve(Modules.STORE)
      const [first] = await store.listStores({}, { take: 1 })
      if (first) {
        await store.updateStores(first.id, { name: "Deneme Dükkanı" })
      }
      const answer = await settle(http.get<Manifest>("/admin/public-config/manifest"))

      expect(answer.status).toBe(200)
      expect(String(answer.headers["content-type"])).toContain("application/manifest+json")
      // Kept a few minutes: a page without a session cannot make the server read each time
      expect(answer.headers["cache-control"]).toBe("public, max-age=300")
      expect(answer.data).toMatchObject({
        name: first ? "Deneme Dükkanı" : "Quant Ticaret Panel",
        start_url: "/",
        scope: "/",
        display: "standalone",
      })
      expect(answer.data.theme_color).toMatch(/^#[0-9a-f]{6}$/)
      expect(answer.data.icons?.map((icon) => icon.sizes)).toEqual(
        expect.arrayContaining(["192x192", "512x512"])
      )
      expect(JSON.stringify(answer.data)).not.toMatch(/@/)
    })
  },
})

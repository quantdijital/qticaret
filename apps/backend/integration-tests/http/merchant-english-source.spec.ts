import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(120 * 1000)

/**
 * The English Merchant source (docs/24 §3 C9, D1-7): turning it on is
 * refused while the shop does not sell abroad; the rest of the marketing
 * section saves as before.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient

    it("refuses the English source before foreign sales, and saves the rest", async () => {
      const owner = await createAdminUser(http, getContainer())
      const save = (body: Record<string, unknown>) =>
        settle(
          http.post<{ values?: Record<string, unknown> }>(
            "/admin/platform-settings/marketing",
            body,
            { headers: owner.headers }
          )
        )

      const refused = await save({ merchant_en_enabled: true })
      const rest = await save({ abandoned_cart_enabled: true })
      const off = await save({ merchant_en_enabled: false })

      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(
        /platform_settings\.merchant_en_needs_foreign_sales/
      )
      expect(rest.status).toBe(200)
      expect(rest.data.values).toMatchObject({
        abandoned_cart_enabled: true,
        merchant_en_enabled: false,
      })
      expect(off.status).toBe(200)

      // The panel's switch: off, and not to be turned on while the shop does not sell abroad
      const status = await http.get<{
        google: { english_source: { enabled: boolean; foreign_sales: boolean } }
      }>("/admin/google", { headers: owner.headers })
      expect(status.data.google.english_source).toEqual({ enabled: false, foreign_sales: false })
    })
  },
})

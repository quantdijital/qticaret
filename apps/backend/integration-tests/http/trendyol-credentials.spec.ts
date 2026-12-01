import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { captureOutput } from "../helpers/logs"
import { nextSerial } from "../helpers/plan-limits"
import { basicAuth } from "../../src/lib/marketplaces/trendyol/credentials"

jest.setTimeout(120 * 1000)

interface Answer {
  account?: { provider: string; state: string; settings: unknown; secrets: unknown }
  check?: string | null
  message?: string
}

const URL_PATH = "/admin/integrations/credentials"

/**
 * adr/0092 §6, §7 (P1): the shop connects Trendyol with its own key, secret
 * and seller number, through the same credential routes as any provider,
 * only while the package has `marketplaces.trendyol`. Every call goes to the
 * fake Trendyol on this machine.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let fake: FakeTrendyol

    managedForThisFile()

    const pushFlag = async (on: boolean) => {
      const pushed = await settle(
        http.post(
          "/hooks/control-plane/plan",
          signed(
            doc(nextSerial(), {
              limits: { ...NO_LIMITS },
              platform_flags: { [MARKETPLACES_TRENDYOL]: on },
            })
          )
        )
      )
      expect(pushed.status).toBe(200)
      const flags = getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      expect(await flags.isFeatureEnabled(MARKETPLACES_TRENDYOL)).toBe(on)
    }
    const post = (path: string, body: unknown) =>
      settle(http.post<Answer>(`${URL_PATH}/${path}`, body, { headers: owner.headers }))
    const body = (secret = fake.account.apiSecret, sellerId = fake.account.sellerId) => ({
      settings: { seller_id: sellerId, test_mode: false },
      secrets: { api_key: fake.account.apiKey, api_secret: secret },
    })

    beforeAll(async () => {
      fake = await startFakeTrendyol()
      process.env["TRENDYOL_BASE_URL"] = fake.url
    })

    afterAll(async () => {
      Reflect.deleteProperty(process.env, "TRENDYOL_BASE_URL")
      await fake.close()
    })

    beforeEach(async () => {
      owner = await createAdminUser(http, getContainer())
    })

    it("refuses connecting and testing while the package has no Trendyol; asks nobody", async () => {
      await pushFlag(false)
      fake.requests.length = 0

      const saved = await post("trendyol", body())
      const checked = await post("trendyol/check", {})

      for (const refused of [saved, checked]) {
        expect([refused.status, refused.data.message]).toEqual([
          403,
          "marketplaces.trendyol_not_in_plan",
        ])
      }
      expect(fake.requests).toEqual([])
    })

    it("connects with the shop's own account; no answer or log holds a secret", async () => {
      await pushFlag(true)
      let saved!: Awaited<ReturnType<typeof post>>
      let checked!: Awaited<ReturnType<typeof post>>
      const output = await captureOutput(async () => {
        saved = await post("trendyol", body())
        checked = await post("trendyol/check", {})
      })

      expect(saved.status).toBe(200)
      expect(saved.data).toMatchObject({
        check: "valid",
        account: {
          provider: "trendyol",
          state: "connected",
          settings: { seller_id: fake.account.sellerId, test_mode: false },
          secrets: { api_key: true, api_secret: true },
        },
      })
      expect(checked.data).toMatchObject({ check: "valid" })
      expect(fake.requests.at(-1)?.userAgent).toBe(`${fake.account.sellerId} - SelfIntegration`)
      const said = JSON.stringify([saved.data, checked.data]) + output
      expect(said).not.toContain(fake.account.apiKey)
      expect(said).not.toContain(fake.account.apiSecret)
      // Nor the Authorization header's value (security review D4)
      expect(said).not.toContain(
        basicAuth({ apiKey: fake.account.apiKey, apiSecret: fake.account.apiSecret }).slice(6)
      )
    })

    it("names the field Trendyol refused", async () => {
      await pushFlag(true)

      const wrongSecret = await post("trendyol", body("wrong-secret-0000"))
      const wrongSeller = await post("trendyol", body(undefined, "999"))
      const notDigits = await post("trendyol", body(undefined, "abc"))

      expect([wrongSecret.status, wrongSecret.data.message]).toEqual([
        400,
        "trendyol.secret_invalid",
      ])
      expect([wrongSeller.status, wrongSeller.data.message]).toEqual([
        400,
        "trendyol.merchant_invalid",
      ])
      expect(notDigits.status).toBe(400)
    })
  },
})

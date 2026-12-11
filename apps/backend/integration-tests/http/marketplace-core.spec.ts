import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import { startFakeTrendyol } from "@qticaret/testing"
import type { FakeTrendyol } from "@qticaret/testing"
import { ProviderError } from "../../src/lib/errors"
import type { MarketplaceIssue } from "../../src/lib/marketplaces/issues"
import { MARKETPLACE_MODULE } from "../../src/modules/marketplace"
import type MarketplaceModuleService from "../../src/modules/marketplace/service"
import { NO_LIMITS } from "../../src/modules/control-plane/types"
import { MARKETPLACES_TRENDYOL } from "../../src/modules/platform-settings/features"
import { noteCallFailed, noteCallWorked } from "../../src/workflows/marketplace/core"
import { reportIssues } from "../../src/workflows/marketplace/issues"
import { createAdminUser } from "../helpers/admin"
import { doc, managedForThisFile, signed } from "../helpers/control-plane"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { nextSerial } from "../helpers/plan-limits"

jest.setTimeout(120 * 1000)

const ROOT = "/admin/marketplaces/trendyol"

type Answer = Record<string, unknown> & { message?: string }

const rejected = (text: string): MarketplaceIssue => ({
  code: "rejected",
  transient: false,
  text,
  severity: "error",
})

/**
 * docs/entegrasyonlar/pazaryeri-standardi.md S1, adr/0092 §7, §10: the
 * channel's state and sync line, the issue list with its grouped bell, the
 * 401/403 threshold and the instance binding, on the migrated tables.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let fake: FakeTrendyol

    managedForThisFile()

    const marketplace = () => getContainer().resolve<MarketplaceModuleService>(MARKETPLACE_MODULE)
    const get = (path: string) =>
      settle(http.get<Answer>(`${ROOT}${path}`, { headers: owner.headers }))
    const status = async () => (await get("/status")).data["status"] as Record<string, unknown>
    const bells = async (trigger: string) =>
      getContainer()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ trigger_type: `marketplaces.${trigger}` })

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
    }
    const connect = async () => {
      const saved = await settle(
        http.post(
          "/admin/integrations/credentials/trendyol",
          {
            settings: { seller_id: fake.account.sellerId, test_mode: false },
            secrets: { api_key: fake.account.apiKey, api_secret: fake.account.apiSecret },
          },
          { headers: owner.headers }
        )
      )
      expect(saved.status).toBe(200)
    }
    const refreshed = async () => {
      const queued = await settle(
        http.post<Answer>(`${ROOT}/catalog/refresh`, {}, { headers: owner.headers })
      )
      expect(queued.status).toBe(202)
      for (let attempt = 0; attempt < 200; attempt++) {
        const overview = (await get("")).data["overview"] as Record<string, unknown>
        if (overview["refresh_running"] === false) {
          return overview
        }
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      throw new Error("the catalogue refresh did not finish")
    }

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
      await pushFlag(true)
    })

    it("hides the status and issues routes with the channel's flag", async () => {
      await pushFlag(false)
      expect((await get("/status")).status).toBe(404)
      expect((await get("/issues")).status).toBe(404)
    })

    it("binds the channel where its account is saved and notes each sync", async () => {
      await connect()
      expect(await status()).toMatchObject({ state: "active", bound: "here" })
      // Saving the account opens no issue of the account's. Only those are this case's:
      // on CI a bundle's file before this one can leave a minute job (the order poll)
      // running against its closed fake, which records an order issue after the database
      // went back to the booted state, so it lands in this file's snapshot (dev, 2026-12-11)
      const account = await get("/issues?subject_type=account&limit=100")
      expect(account.status).toBe(200)
      expect(account.data["issues"]).toEqual([])

      await refreshed()
      const syncs = (await status())["syncs"] as Record<string, unknown>[]
      // The catalogue's refresh is this case's; a minute job (the stock sync) may run
      // against the fake meanwhile and note its own row, which is not under test here
      expect(syncs.filter((sync) => sync["kind"] === "catalog")).toEqual([
        expect.objectContaining({
          kind: "catalog",
          last_error: null,
          age_minutes: 0,
          stalled: false,
        }),
      ])
    })

    it("reads nothing on a copy bound elsewhere until the account is saved here", async () => {
      await connect()
      await marketplace().bindInstance("trendyol", "another-instance")
      expect(await status()).toMatchObject({ bound: "elsewhere" })

      fake.requests.length = 0
      await refreshed()
      expect(fake.requests).toEqual([])

      await connect()
      expect(await status()).toMatchObject({ bound: "here" })
    })

    it("groups one hour's issues of a kind into one bell and counts a repeat as an attempt", async () => {
      const at = new Date("2026-12-01T10:05:00Z")
      const items = ["v1", "v2", "v3"].map((id) => ({
        subject_type: "listing" as const,
        subject_id: `variant_${id}_${String(Date.now())}`,
        trigger: "listing_rejected" as const,
        issue: rejected("Görsel en az 1200 piksel olmalı."),
      }))
      const before = (await bells("listing_rejected")).length

      await reportIssues(getContainer(), "trendyol", items, at)
      await reportIssues(getContainer(), "trendyol", items, new Date("2026-12-01T10:40:00Z"))

      expect((await bells("listing_rejected")).length).toBe(before + 1)
      const listed = await get("/issues?limit=100")
      expect(listed.status).toBe(200)
      const ours = (listed.data["issues"] as Record<string, unknown>[]).filter((issue) =>
        items.some((item) => item.subject_id === issue["subject_id"])
      )
      expect(ours).toHaveLength(3)
      expect(ours[0]).toMatchObject({
        code: "rejected",
        trigger_type: "listing_rejected",
        text: "Görsel en az 1200 piksel olmalı.",
        attempts: 2,
      })

      // The next hour is a new group: told again
      await reportIssues(getContainer(), "trendyol", items, new Date("2026-12-01T11:01:00Z"))
      expect((await bells("listing_rejected")).length).toBe(before + 2)
    })

    it("refuses an unknown issue filter", async () => {
      expect((await get("/issues?status=bogus")).status).toBe(400)
    })

    it("suspends at the fifth 401 over fifteen minutes, tells it once, and opens on success", async () => {
      await connect()
      const refused = new ProviderError({
        provider: "trendyol",
        providerCode: "http_401",
        retryable: false,
      })
      const start = Date.parse("2026-12-01T12:00:00Z")
      const before = (await bells("credentials_invalid")).length
      const open = (await status())["open_issues"] as number
      for (const minute of [0, 1, 2, 3]) {
        await noteCallFailed(getContainer(), "trendyol", refused, new Date(start + minute * 60_000))
      }
      expect(await status()).toMatchObject({ state: "active" })

      await noteCallFailed(getContainer(), "trendyol", refused, new Date(start + 15 * 60_000))
      await noteCallFailed(getContainer(), "trendyol", refused, new Date(start + 16 * 60_000))
      expect(await status()).toMatchObject({ state: "suspended_auth", open_issues: open + 1 })
      expect((await bells("credentials_invalid")).length).toBe(before + 1)

      await noteCallWorked(getContainer(), "trendyol")
      expect(await status()).toMatchObject({ state: "active", open_issues: open })
    })

    it("does not end the 401 streak on a catalogue read (review D1)", async () => {
      await connect()
      const refused = new ProviderError({
        provider: "trendyol",
        providerCode: "http_403",
        retryable: false,
      })
      const start = Date.now()
      for (const minute of [0, 1, 2, 3]) {
        await noteCallFailed(getContainer(), "trendyol", refused, new Date(start + minute * 60_000))
      }
      await refreshed()
      await noteCallFailed(getContainer(), "trendyol", refused, new Date(start + 15 * 60_000))
      expect(await status()).toMatchObject({ state: "suspended_auth" })
      await noteCallWorked(getContainer(), "trendyol")
    })

    it("asks nothing for a leaf's attributes on a copy bound elsewhere (review D2)", async () => {
      await connect()
      await refreshed()
      await marketplace().bindInstance("trendyol", "another-instance")
      fake.requests.length = 0
      const refused = await settle(
        http.post<Answer>(`${ROOT}/categories/100/attributes`, {}, { headers: owner.headers })
      )
      expect([refused.status, refused.data.message]).toEqual([409, "marketplaces.instance_unbound"])
      expect(fake.requests).toEqual([])
      await connect()
    })

    it("gives a read-only member the issue's code and counts, not the marketplace's text (D4)", async () => {
      const subject = `variant_ro_${String(Date.now())}`
      await reportIssues(getContainer(), "trendyol", [
        {
          subject_type: "listing",
          subject_id: subject,
          trigger: "listing_rejected",
          issue: rejected("Gizli ayrıntı"),
        },
      ])
      const reader = await createAdminUser(http, getContainer(), "readonly")
      const listed = await settle(
        http.get<Answer>(`${ROOT}/issues?limit=100`, { headers: reader.headers })
      )
      expect(listed.status).toBe(200)
      const ours = (listed.data["issues"] as Record<string, unknown>[]).find(
        (issue) => issue["subject_id"] === subject
      )
      expect(ours).toMatchObject({ code: "rejected", text: null, attempts: 1 })
      const full = (await get("/issues?limit=100")).data["issues"] as Record<string, unknown>[]
      expect(full.find((issue) => issue["subject_id"] === subject)).toMatchObject({
        text: "Gizli ayrıntı",
      })
    })
  },
})

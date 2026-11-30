import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { CAMPAIGNS_MODULE } from "../../src/modules/campaigns"
import type CampaignsModuleService from "../../src/modules/campaigns/service"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

interface Campaign {
  id: string
  translations: { en?: { subject: string | null } }
  untranslated: string
}

/**
 * docs/27 M3: a campaign's e-mail per language. The English is saved
 * beside the Turkish and held to the same checks; a new campaign leaves
 * out those whose language it lacks; the preview shows a language with
 * its footer in it; the report counts by language.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: Awaited<ReturnType<typeof createAdminUser>>

    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    const post = <T>(path: string, body: unknown) =>
      settle(
        http.post<T & { message?: string }>(`/admin/bulk-messages${path}`, body, {
          headers: admin.headers,
        })
      )
    const get = <T>(path: string) =>
      settle(http.get<T>(`/admin/bulk-messages${path}`, { headers: admin.headers }))

    beforeEach(async () => {
      const container = getContainer()
      admin = await createAdminUser(http, container)
      await container.resolve(Modules.USER).updateUsers({ id: admin.userId, first_name: "Selin" })
      await settings().setFeature("marketing.campaigns", true, null)
      await settings().saveSection("seo", { canonical_host: "magaza.example" }, null)
    })

    it("saves the English beside the Turkish; a new campaign skips those it lacks", async () => {
      const created = await post<{ campaign: Campaign }>("", {
        name: "Kış",
        channel: "email",
        audience: [{ kind: "all_consented" }],
        subject: "Kış indirimi",
        body: doc("Fırsatlar başladı."),
      })
      expect(created.status).toBe(201)
      expect(created.data.campaign.untranslated).toBe("skip")
      const id = created.data.campaign.id
      const saved = await post<{ campaign: Campaign }>(`/${id}`, {
        translations: { en: { subject: "Winter sale", preheader: null, body: doc("Deals on.") } },
        untranslated: "source",
      })
      expect(saved.status).toBe(200)
      const read = await get<{ campaign: Campaign }>(`/${id}`)
      expect(read.data.campaign.translations.en?.subject).toBe("Winter sale")
      expect(read.data.campaign.untranslated).toBe("source")

      const refused = await post(`/${id}`, {
        translations: { en: { subject: "{unknown}", preheader: null, body: doc("x") } },
      })
      expect(refused.status).toBe(400)

      const preview = await get<{ subject: string; html: string }>(`/${id}/preview?locale=en`)
      expect(preview.status).toBe(200)
      expect(preview.data.subject).toBe("Winter sale")
      expect(preview.data.html).toContain("Deals on.")
      expect(preview.data.html).not.toContain("Bu iletileri almak istemiyorum")
    })

    it("counts the report by language", async () => {
      const created = await post<{ campaign: Campaign }>("", {
        name: "Dil raporu",
        channel: "email",
        audience: [{ kind: "all_consented" }],
        subject: "Konu",
        body: doc("Metin"),
      })
      const id = created.data.campaign.id
      const service = getContainer().resolve<CampaignsModuleService>(CAMPAIGNS_MODULE)
      await service.freeze(
        id,
        [
          { recipient_hash: "a".repeat(64), source: "consent", source_id: "c1", customer_id: null },
          {
            recipient_hash: "b".repeat(64),
            source: "consent",
            source_id: "c2",
            customer_id: null,
            locale: "en",
            status: "skipped",
            reason: "untranslated",
          },
        ],
        {}
      )
      const report = await get<{ report: { locales: { locale: string; skipped: number }[] } }>(
        `/${id}/report`
      )
      expect(report.data.report.locales).toEqual([
        expect.objectContaining({ locale: "tr", targeted: 1, pending: 1 }),
        expect.objectContaining({ locale: "en", targeted: 1, skipped: 1 }),
      ])
    })
  },
})

import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import type { Campaign } from "../helpers/campaigns"
import { campaignFixture } from "../helpers/campaigns"
import type { HttpClient } from "../helpers/http"

jest.setTimeout(180 * 1000)

const doc = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
})

const OPT_OUT = "Ret için RET yazıp 4600'e gönderin."
const OPT_OUT_EN = "To opt out, text STOP to 4600."

/**
 * docs/27 M3 left-overs: the test send goes in the language the editor
 * shows (its content, footer and way out), and a text has its own
 * language too: an English text with the English opt-out line, counted
 * with it, the Turkish line when the shop has written no English one.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    const f = campaignFixture(http, getContainer)

    it("sends the test in the language asked, and refuses one the campaign lacks", async () => {
      const campaign = await f.draft()
      const missing = await f.post(`/${campaign.id}/test-send`, { locale: "en" })
      expect([missing.status, missing.data.message]).toEqual([400, "campaigns.content_missing"])
      expect(f.fake.messages).toHaveLength(0)

      const saved = await f.post(`/${campaign.id}`, {
        translations: { en: { subject: "Winter sale", preheader: null, body: doc("Deals on.") } },
      })
      expect(saved.status).toBe(200)
      const test = await f.post(`/${campaign.id}/test-send`, { locale: "en" })
      expect(test.status).toBe(200)
      const [english] = f.fake.messages
      expect(english?.to).toEqual([f.admin.email])
      expect(english?.subject).toBe("[Test] Winter sale")
      expect(english?.html).toContain("Deals on.")
      expect(english?.html).toContain("I no longer want these messages")
      expect(english?.html).not.toContain("Bu iletileri almak istemiyorum")

      // No language named: the Turkish, as before
      await f.post(`/${campaign.id}/test-send`, {})
      expect(f.fake.messages[1]?.subject).toMatch(/^\[Deneme\] /)
      const unknown = await f.post(`/${campaign.id}/test-send`, { locale: "de" })
      expect(unknown.status).toBe(400)
    })

    it("writes a text per language with its own opt-out line, counted with it", async () => {
      await f.settings().saveSection("marketing", { sms_opt_out_text: OPT_OUT }, null)
      const created = await f.post<{ campaign: Campaign }>("", {
        name: "Kış SMS",
        channel: "sms",
        audience: [{ kind: "all_consented" }],
        sms_text: "Kış indirimi başladı",
        translations: {
          en: { subject: null, preheader: null, body: null, sms: "Winter sale is on" },
        },
      })
      expect(created.status).toBe(201)
      const id = created.data.campaign.id

      // No English line yet: the Turkish one goes with the English text, never none
      const fallback = await f.get<{ text: string }>(`/${id}/preview?locale=en`)
      expect(fallback.data.text).toContain("Winter sale is on.")
      expect(fallback.data.text).toContain(OPT_OUT)

      await f
        .settings()
        .saveSection("marketing", { sms_opt_out_translations: { en: OPT_OUT_EN } }, null)
      const english = await f.get<{ text: string; parts: number }>(`/${id}/preview?locale=en`)
      expect(english.data.text).toContain(OPT_OUT_EN)
      expect(english.data.text).not.toContain(OPT_OUT)
      expect(english.data.parts).toBe(1)
      const turkish = await f.get<{ text: string }>(`/${id}/preview`)
      expect(turkish.data.text).toContain("Kış indirimi başladı.")
      expect(turkish.data.text).toContain(OPT_OUT)

      const long = await f.post(`/${id}`, {
        translations: {
          en: { subject: null, preheader: null, body: null, sms: "a".repeat(500) },
        },
      })
      expect([long.status, long.data.message]).toEqual([400, "campaigns.sms_too_long"])
      const read = await f.get<{ campaign: { translations: { en?: { sms?: string } } } }>(`/${id}`)
      expect(read.data.campaign.translations.en?.sms).toBe("Winter sale is on")
    })
  },
})

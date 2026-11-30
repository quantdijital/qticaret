import { randomUUID } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeMail } from "@qticaret/testing"
import type { FakeMail } from "@qticaret/testing"
import { MARKETING_AUTOMATIONS_MODULE } from "../../src/modules/marketing-automations"
import type MarketingAutomationsModuleService from "../../src/modules/marketing-automations/service"
import { MESSAGING_MODULE } from "../../src/modules/messaging"
import type MessagingModuleService from "../../src/modules/messaging/service"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { runAutomation } from "../../src/workflows/marketing/automations/send"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"

jest.setTimeout(120 * 1000)

const address = (name: string) => `${name}-${randomUUID().slice(0, 8)}@example.com`

/** docs/27 M4: the welcome automation end to end, once per address, with consent only. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeMail
    let admin: { headers: Record<string, string> }
    const backend = process.env["BACKEND_URL"]

    const messaging = () => getContainer().resolve<MessagingModuleService>(MESSAGING_MODULE)
    const mailsTo = (email: string) => fake.messages.filter(({ to }) => to.includes(email))
    const consent = (email: string, status: "granted" | "revoked") =>
      messaging().recordConsent({
        channel: "email",
        address: email,
        status,
        source: "newsletter",
        evidence: { text_version: "test" },
      })

    beforeAll(async () => {
      fake = await startFakeMail()
      Object.assign(process.env, {
        EMAIL_TRANSPORT: "mailpit",
        MAILPIT_URL: fake.url,
        EMAIL_FROM: "bildirim@platform.example",
        BACKEND_URL: "https://api.magaza.example",
      })
    })

    afterAll(async () => {
      for (const name of ["EMAIL_TRANSPORT", "MAILPIT_URL", "EMAIL_FROM"]) {
        Reflect.deleteProperty(process.env, name)
      }
      if (backend === undefined) {
        Reflect.deleteProperty(process.env, "BACKEND_URL")
      } else {
        process.env["BACKEND_URL"] = backend
      }
      await fake.close()
    })

    beforeEach(async () => {
      const container = getContainer()
      admin = await createAdminUser(http, container)
      const settings = container.resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
      await settings.saveSection("seo", { canonical_host: "magaza.example.com" }, null)
      await settings.saveSection("notifications", { email_daily_limit: 200_000 }, null)
      fake.messages.length = 0
    })

    it("is off by default and turned on with its delay from the panel's section", async () => {
      const before = await http.get<{ values: Record<string, unknown> }>(
        "/admin/platform-settings/automations",
        { headers: admin.headers }
      )
      expect(before.data.values).toMatchObject({
        welcome_enabled: false,
        review_request_enabled: false,
        winback_enabled: false,
        price_drop_enabled: false,
      })
      await http.post(
        "/admin/platform-settings/automations",
        { welcome_enabled: true, welcome_delay_hours: 0 },
        { headers: admin.headers }
      )
      const list = await http.get<{ automations: { key: string; enabled: boolean }[] }>(
        "/admin/marketing-automations",
        { headers: admin.headers }
      )
      expect(list.data.automations.map(({ key }) => key)).toEqual([
        "welcome",
        "cart_reminder",
        "review_request",
        "winback",
        "price_drop",
        "back_in_stock",
      ])
      expect(list.data.automations.find(({ key }) => key === "welcome")?.enabled).toBe(true)
    })

    it("welcomes a new subscriber once, with the way out, however often it runs", async () => {
      await http.post(
        "/admin/platform-settings/automations",
        { welcome_enabled: true, welcome_delay_hours: 0 },
        { headers: admin.headers }
      )
      const email = address("bulten")
      await consent(email, "granted")

      const first = await runAutomation(getContainer(), "welcome", 100, new Date())
      const second = await runAutomation(getContainer(), "welcome", 100, new Date())
      const rows = await getContainer()
        .resolve<MarketingAutomationsModuleService>(MARKETING_AUTOMATIONS_MODULE)
        .listAutomationSends({ automation: "welcome" })
      const list = await http.get<{ automations: { key: string; sent_30d: number }[] }>(
        "/admin/marketing-automations",
        { headers: admin.headers }
      )

      const [mail] = mailsTo(email)
      expect(first.outcomes["sent"]).toBeGreaterThanOrEqual(1)
      expect(second.outcomes["sent"] ?? 0).toBe(0)
      expect(mailsTo(email)).toHaveLength(1)
      expect(mail?.template).toBe("automation.welcome")
      expect(mail?.headers["List-Unsubscribe"]).toMatch(/^<https?:\/\//)
      expect(mail?.html).toContain("https://magaza.example.com")
      // Ids and a keyed hash only: the address is nowhere in the row
      expect(JSON.stringify(rows)).not.toContain(email)
      expect(list.data.automations.find(({ key }) => key === "welcome")?.sent_30d).toBe(
        rows.filter(({ outcome }) => outcome === "sent").length
      )
    })

    it("sends nothing to an address that withdrew its consent", async () => {
      await http.post(
        "/admin/platform-settings/automations",
        { welcome_enabled: true, welcome_delay_hours: 0 },
        { headers: admin.headers }
      )
      const email = address("vazgecti")
      await consent(email, "granted")
      await consent(email, "revoked")

      await runAutomation(getContainer(), "welcome", 100, new Date())

      expect(mailsTo(email)).toHaveLength(0)
    })
  },
})

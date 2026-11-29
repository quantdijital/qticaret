import { randomUUID } from "node:crypto"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeMail } from "@qticaret/testing"
import type { FakeMail } from "@qticaret/testing"
import { MESSAGE_TEMPLATES } from "../../src/lib/messaging/templates"
import { deliver } from "../../src/workflows/messaging/deliver"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { createAdminUser } from "../helpers/admin"
import { registerCustomer } from "../helpers/customer"
import { eventually } from "../helpers/eventually"
import { createStorefront } from "../helpers/storefront"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

interface View {
  name: string
  locale: string
  enabled: boolean
  fields: { field: string; default: string; text: string | null }[]
}

/** docs/24 E3: the shop's words for its customer messages in English, beside the Turkish. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let fake: FakeMail
    const LIST = "/admin/messaging/customer-messages"
    const MAIL_ENV = ["EMAIL_TRANSPORT", "RESEND_API_KEY", "RESEND_BASE_URL", "EMAIL_FROM"]
    const saved: Record<string, string | undefined> = {}

    const get = <T>(path: string, headers = owner.headers) =>
      settle(http.get<T & { message?: string }>(path, { headers }))
    const post = <T>(path: string, body: unknown, headers = owner.headers) =>
      settle(http.post<T & { message?: string }>(path, body, { headers }))
    const subjectOf = (view: View | undefined) =>
      view?.fields.find((each) => each.field === "subject")
    const send = (id: string, to: string, locale?: "en") =>
      deliver(getContainer(), {
        template: "order.delivered",
        resource: { type: "order", id },
        recipients: { email: to },
        receiverId: null,
        vars: MESSAGE_TEMPLATES["order.delivered"].sample,
        ...(locale ? { locale } : {}),
      })

    beforeAll(async () => {
      fake = await startFakeMail()
      for (const name of MAIL_ENV) {
        saved[name] = process.env[name]
      }
      Object.assign(process.env, {
        EMAIL_TRANSPORT: "resend",
        RESEND_API_KEY: fake.apiKey,
        RESEND_BASE_URL: fake.url,
        EMAIL_FROM: "bildirim@platform.example",
      })
    })

    afterAll(async () => {
      for (const name of MAIL_ENV) {
        if (saved[name] === undefined) {
          Reflect.deleteProperty(process.env, name)
        } else {
          process.env[name] = saved[name]
        }
      }
      await fake.close()
    })

    beforeEach(async () => {
      owner = await createAdminUser(http, getContainer())
    })

    it("keeps English words apart from the Turkish and sends them in English orders", async () => {
      const english = await post<{ customer_message: View }>(
        `${LIST}/order.delivered/translations/en`,
        { subject: "Delivered, {müşteri_adı}" }
      )
      expect(english.status).toBe(200)
      expect(english.data.customer_message.locale).toBe("en")
      expect(subjectOf(english.data.customer_message)?.text).toBe("Delivered, {müşteri_adı}")

      const turkishList = await get<{ messages: View[] }>(LIST)
      const turkish = turkishList.data.messages.find((each) => each.name === "order.delivered")
      expect(subjectOf(turkish)?.text).toBeNull()
      const englishList = await get<{ messages: View[] }>(`${LIST}?locale=en`)
      const listed = englishList.data.messages.find((each) => each.name === "order.delivered")
      expect(subjectOf(listed)?.text).toBe("Delivered, {müşteri_adı}")
      expect(subjectOf(listed)?.default).not.toBe(subjectOf(turkish)?.default)

      const preview = await get<{ email: { subject: string } }>(
        "/admin/messaging/templates/order.delivered/preview?locale=en"
      )
      expect(preview.data.email.subject).toBe("Delivered, Ayşe")

      expect(await send("order_e3_en", "english@example.com", "en")).toEqual({ email: "sent" })
      expect(await send("order_e3_tr", "turkish@example.com")).toEqual({ email: "sent" })
      const inEnglish = fake.messages.find((each) => each.to.includes("english@example.com"))
      const inTurkish = fake.messages.find((each) => each.to.includes("turkish@example.com"))
      expect(inEnglish?.subject).toBe("Delivered, Ayşe")
      expect(inTurkish?.subject).not.toContain("Delivered")
    })

    it("writes a reset link asked on an English page in English, to the English page", async () => {
      const customer = await registerCustomer(http, await createStorefront(getContainer()))
      await getContainer()
        .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
        .saveSection("seo", { canonical_host: "magaza.example.com" }, null)
      const reset = (locale: string) =>
        settle(
          http.post(`/auth/customer/emailpass/reset-password?locale=${locale}`, {
            identifier: customer.email,
          })
        )

      expect((await reset("de")).status).toBe(400)
      expect((await reset("en")).status).toBe(201)
      // Resend's tag keeps letters, digits, `_` and `-` only (transports.ts
      // `tagOf`): the template arrives as `account_password_reset`
      const resets = () =>
        fake.messages.filter(
          (each) => each.to.includes(customer.email) && each.template === "account_password_reset"
        )
      const [mail] = await eventually(
        () => Promise.resolve(resets()),
        (found) => found.length > 0
      )
      expect(resets()).toHaveLength(1)
      expect(mail?.html).toContain('<html lang="en">')
      expect(mail?.html).toMatch(
        /href="https:\/\/magaza\.example\.com\/en\/account\/reset#token=[^"&]+&amp;email=/
      )
    })

    it("writes a verification code asked on an English page in English", async () => {
      await getContainer()
        .resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
        .saveSection("seo", { canonical_host: "magaza.example.com" }, null)
      const email = `verify-en-${randomUUID()}@example.com`
      const { data } = await http.post<{ token: string }>("/auth/customer/emailpass/register", {
        email,
        password: randomUUID(),
      })
      const ask = (locale: string) =>
        settle(
          http.post(
            `/auth/verification/request?locale=${locale}`,
            { entity_id: email, entity_type: "email" },
            { headers: { authorization: `Bearer ${data.token}` } }
          )
        )

      expect((await ask("de")).status).toBe(400)
      expect((await ask("en")).status).toBe(201)
      const [mail] = await eventually(
        () =>
          Promise.resolve(
            fake.messages.filter(
              (each) => each.to.includes(email) && each.template === "account_verify_email"
            )
          ),
        (found) => found.length > 0
      )
      expect(mail?.html).toContain('<html lang="en">')
      expect(mail?.html).toMatch(/href="https:\/\/magaza\.example\.com\/en\/account\/verify\?code=/)
    })

    it("refuses Turkish as a translation, an unknown language, and a switch in English", async () => {
      const turkish = await post(`${LIST}/order.delivered/translations/tr`, { subject: "x" })
      const unknown = await post(`${LIST}/order.delivered/translations/de`, { subject: "x" })
      const switched = await post(`${LIST}/order.delivered/translations/en`, { enabled: false })
      const list = await get(`${LIST}?locale=de`)

      expect([turkish.status, turkish.data.message]).toEqual([400, "translation.locale_is_source"])
      expect([unknown.status, unknown.data.message]).toEqual([400, "translation.locale_invalid"])
      expect(switched.status).toBe(400)
      expect(list.status).toBe(400)
    })
  },
})

import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeMail } from "@qticaret/testing"
import type { FakeMail } from "@qticaret/testing"
import { CONTACT_MESSAGES_MODULE } from "../../src/modules/contact-messages"
import type ContactMessagesModuleService from "../../src/modules/contact-messages/service"
import { createAdminUser } from "../helpers/admin"
import { eventually } from "../helpers/eventually"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"
import { createStorefront } from "../helpers/storefront"
import type { Storefront } from "../helpers/storefront"

jest.setTimeout(120 * 1000)

interface Listed {
  id: string
  email: string
  subject: string
  company?: string
  website?: string | null
  body: string
  details: Record<string, unknown> | null
}

/**
 * Lead forms (2026-12-01): a demo or quote request through the contact
 * form's route, its company and website sealed, its size and platform in
 * the open details, the staff told its subject only.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let fake: FakeMail
    let storefront: Storefront
    let owner: { headers: Record<string, string> }

    const send = (body: Record<string, unknown>) =>
      settle(
        http.post<{ status?: string; message?: string }>("/store/contact-messages", body, {
          headers: storefront.headers,
        })
      )
    const list = (subject?: string) =>
      settle(
        http.get<{ contact_messages: Listed[]; count: number }>(
          `/admin/contact-messages?status=new${subject ? `&subject=${subject}` : ""}`,
          { headers: owner.headers }
        )
      )
    const lead = (email: string) => ({
      name: "Ayşe Yılmaz",
      email,
      subject: "demo",
      company: "Gizli Bıçak Atölyesi",
      website: "gizlibicak.com.tr",
      monthly_orders: "100-1000",
      current_platform: "ikas",
      consent: true,
    })

    beforeAll(async () => {
      fake = await startFakeMail()
      Object.assign(process.env, {
        EMAIL_TRANSPORT: "mailpit",
        MAILPIT_URL: fake.url,
        EMAIL_FROM: "bildirim@platform.example",
      })
    })

    afterAll(async () => {
      for (const name of ["EMAIL_TRANSPORT", "MAILPIT_URL", "EMAIL_FROM"]) {
        Reflect.deleteProperty(process.env, name)
      }
      await fake.close()
    })

    beforeEach(async () => {
      const container = getContainer()
      storefront = await createStorefront(container)
      owner = await createAdminUser(http, container)
      await http.post(
        "/admin/platform-settings/notifications",
        { staff_emails: ["sahip@magaza.example"] },
        { headers: owner.headers }
      )
      fake.messages.length = 0
    })

    it("keeps a demo request sealed, lists it by subject and mails its subject only", async () => {
      const email = `demo-${String(Date.now())}@example.com`
      const sent = await send(lead(email))
      expect([sent.status, sent.data.status]).toEqual([202, "received"])

      const { data } = await list("demo")
      const mine = data.contact_messages.find((row) => row.email === email)
      expect(mine).toMatchObject({
        subject: "demo",
        company: "Gizli Bıçak Atölyesi",
        website: "https://gizlibicak.com.tr/",
        body: "",
        details: { monthly_orders: "100-1000", current_platform: "ikas", consent: true },
      })
      // Another subject's list leaves it out
      const others = await list("order")
      expect(others.data.contact_messages.some((row) => row.email === email)).toBe(false)

      const [row] = await getContainer()
        .resolve<ContactMessagesModuleService>(CONTACT_MESSAGES_MODULE)
        .listContactMessages({ id: mine?.id ?? "" }, { take: 1 })
      expect(row?.sealed).not.toContain("Gizli")
      expect(row?.sealed).not.toContain("gizlibicak")
      expect(JSON.stringify(row?.details)).not.toContain("Gizli")

      const [mail] = await eventually(
        () =>
          Promise.resolve(fake.messages.filter(({ to }) => to.includes("sahip@magaza.example"))),
        (mails) => mails.length > 0
      )
      expect(mail?.subject).toContain("Demo talebi")
      expect(JSON.stringify(mail)).not.toContain("Gizli")
      expect(JSON.stringify(mail)).not.toContain(email)
      const bell = await getContainer()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ channel: "feed", resource_id: mine?.id ?? "" })
      expect(bell[0]?.data).toMatchObject({ kind: "contact_message", subject: "demo" })
    })

    it("keeps a quote's service and message", async () => {
      const email = `teklif-${String(Date.now())}@example.com`
      const sent = await send({
        ...lead(email),
        subject: "quote",
        service: "Mağaza kurulumu",
        body: "Üç ay içinde geçmek istiyoruz.",
      })
      expect(sent.status).toBe(202)
      const { data } = await list("quote")
      expect(data.contact_messages.find((row) => row.email === email)).toMatchObject({
        body: "Üç ay içinde geçmek istiyoruz.",
        details: { monthly_orders: "100-1000", service: "Mağaza kurulumu" },
      })
    })

    it("refuses a lead without the consent, the company or a size", async () => {
      const email = `eksik-${String(Date.now())}@example.com`
      for (const missing of ["consent", "company", "monthly_orders"]) {
        const body: Record<string, unknown> = { ...lead(email) }
        Reflect.deleteProperty(body, missing)
        const sent = await send(body)
        expect([missing, sent.status]).toEqual([missing, 400])
      }
      const bad = await send({ ...lead(email), website: "javascript:alert(1)" })
      expect(bad.status).toBe(400)
      const { data } = await list()
      expect(data.contact_messages.some((row) => row.email === email)).toBe(false)
    })
  },
})

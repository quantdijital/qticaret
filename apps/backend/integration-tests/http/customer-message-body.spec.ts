import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { startFakeMail } from "@qticaret/testing"
import type { FakeMail } from "@qticaret/testing"
import { starterDesign } from "../../src/lib/email-design/transactional"
import { MESSAGE_TEMPLATES } from "../../src/lib/messaging/templates"
import { deliver } from "../../src/workflows/messaging/deliver"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

interface View {
  name: string
  body: { parts: string[]; design: { blocks: { kind: string }[] } | null } | null
}

/**
 * docs/27 M3 (transactional bodies): an order e-mail laid out in blocks,
 * per language, with its system blocks kept, nothing commercial, a live
 * preview, and the classic e-mail back with "Varsayılana dön".
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let owner: { headers: Record<string, string> }
    let fake: FakeMail
    const LIST = "/admin/messaging/customer-messages"
    const MAIL_ENV = ["EMAIL_TRANSPORT", "RESEND_API_KEY", "RESEND_BASE_URL", "EMAIL_FROM"]
    const saved: Record<string, string | undefined> = {}
    const names = MESSAGE_TEMPLATES["order.delivered"].body?.names ?? []
    const starter = starterDesign(names)
    const own = {
      ...starter,
      blocks: [
        { kind: "heading", id: "own1", text: "Paketiniz geldi {müşteri_adı}" },
        ...starter.blocks,
      ],
    }

    const post = <T>(path: string, body: unknown) =>
      settle(http.post<T & { message?: string }>(path, body, { headers: owner.headers }))
    const get = <T>(path: string) =>
      settle(http.get<T & { message?: string }>(path, { headers: owner.headers }))
    const send = (id: string, to: string, locale?: "en") =>
      deliver(getContainer(), {
        template: "order.delivered",
        resource: { type: "order", id },
        recipients: { email: to },
        receiverId: null,
        vars: MESSAGE_TEMPLATES["order.delivered"].sample,
        ...(locale ? { locale } : {}),
      })
    const mailTo = (to: string) => fake.messages.find((each) => each.to.includes(to))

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

    it("lists the parts, keeps a layout per language and sends it; reset brings the classic back", async () => {
      const list = await get<{ messages: View[] }>(LIST)
      const listed = list.data.messages.find((each) => each.name === "order.delivered")
      expect(listed?.body).toEqual({ parts: names, design: null })
      const fixed = list.data.messages.find((each) => each.name === "consent.confirm")
      expect(fixed?.body ?? null).toBeNull()

      const turkish = await post<{ customer_message: View }>(`${LIST}/order.delivered/body`, {
        body: own,
      })
      expect(turkish.status).toBe(200)
      expect(turkish.data.customer_message.body?.design?.blocks.at(-1)?.kind).toBe("footer")

      const preview = await get<{ email: { html: string } }>(
        "/admin/messaging/templates/order.delivered/preview"
      )
      expect(preview.data.email.html).toContain("Paketiniz geldi Ayşe")

      expect(await send("order_body_tr", "tr-body@example.com")).toEqual({ email: "sent" })
      expect(mailTo("tr-body@example.com")?.html).toContain("Paketiniz geldi Ayşe")
      // No English layout: the classic English e-mail, never the Turkish blocks
      expect(await send("order_body_en", "en-body@example.com", "en")).toEqual({ email: "sent" })
      expect(mailTo("en-body@example.com")?.html).not.toContain("Paketiniz geldi")
      expect(mailTo("en-body@example.com")?.html).toContain('<html lang="en">')

      const english = await post(`${LIST}/order.delivered/body`, {
        locale: "en",
        body: {
          ...starter,
          blocks: [{ kind: "heading", id: "own1", text: "Here it is" }, ...starter.blocks],
        },
      })
      expect(english.status).toBe(200)
      expect(await send("order_body_en2", "en2-body@example.com", "en")).toEqual({ email: "sent" })
      expect(mailTo("en2-body@example.com")?.html).toContain("Here it is")

      const reset = await post<{ customer_message: View }>(`${LIST}/order.delivered/body`, {
        body: null,
      })
      expect(reset.data.customer_message.body?.design).toBeNull()
      expect(await send("order_body_tr2", "tr2-body@example.com")).toEqual({ email: "sent" })
      expect(mailTo("tr2-body@example.com")?.html).not.toContain("Paketiniz geldi")
    })

    it("refuses a commercial block, a removed system block, and a message without parts", async () => {
      const coupon = await post(`${LIST}/order.delivered/body`, {
        body: {
          ...starter,
          blocks: [
            { kind: "coupon", id: "cpn1", promotion_id: null, title: null, note: null },
            ...starter.blocks,
          ],
        },
      })
      expect([coupon.status, coupon.data.message]).toEqual([400, "email_design.commercial_block"])

      const removed = await post(`${LIST}/order.delivered/body`, {
        body: { ...starter, blocks: starter.blocks.filter((each) => each.kind !== "system") },
      })
      expect([removed.status, removed.data.message]).toEqual([
        400,
        "email_design.system_block_missing",
      ])

      const fixed = await post(`${LIST}/consent.confirm/body`, { body: starter })
      expect(fixed.status).toBe(404)
    })

    // PR #584 security review (O1, D1)
    it("keeps a security e-mail's layout fixed, and warns of a link away from the shop", async () => {
      const list = await get<{ messages: View[] }>(LIST)
      const reset = list.data.messages.find((each) => each.name === "account.password_reset")
      expect(reset?.body ?? null).toBeNull()
      const parts = MESSAGE_TEMPLATES["account.password_reset"].body?.names ?? []
      const locked = await post(`${LIST}/account.password_reset/body`, {
        body: starterDesign(parts),
      })
      expect(locked.status).toBe(404)
      const render = await post(`${LIST}/account.password_reset/render`, {
        body: starterDesign(parts),
      })
      expect(render.status).toBe(404)

      const away = await post<{ warnings: string[] }>(`${LIST}/order.delivered/body`, {
        body: {
          ...starter,
          blocks: [
            {
              kind: "button",
              id: "own1",
              label: "Giriş",
              href: "https://baska.example/giris",
            },
            ...starter.blocks,
          ],
        },
      })
      expect([away.status, away.data.warnings]).toEqual([200, ["external_link"]])
      const home = await post<{ warnings: string[] }>(`${LIST}/order.delivered/body`, {
        body: {
          ...starter,
          blocks: [
            { kind: "button", id: "own1", label: "Hesabım", href: "/hesap" },
            ...starter.blocks,
          ],
        },
      })
      expect([home.status, home.data.warnings]).toEqual([200, []])
      await post(`${LIST}/order.delivered/body`, { body: null })
    })

    it("draws a layout not yet saved for the live preview, from the sample", async () => {
      const rendered = await post<{ html: string; bytes: number; clipped: boolean }>(
        `${LIST}/order.delivered/render`,
        { body: own }
      )
      expect(rendered.status).toBe(200)
      expect(rendered.data.html).toContain("Paketiniz geldi Ayşe")
      expect(rendered.data.clipped).toBe(false)
      const list = await get<{ messages: View[] }>(LIST)
      const listed = list.data.messages.find((each) => each.name === "order.delivered")
      expect(listed?.body?.design).toBeNull()
    })
  },
})

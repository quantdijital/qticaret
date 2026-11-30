import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { PLATFORM_SETTINGS_MODULE } from "../../src/modules/platform-settings"
import type PlatformSettingsModuleService from "../../src/modules/platform-settings/service"
import { createAdminUser } from "../helpers/admin"
import type { HttpClient } from "../helpers/http"
import { settle } from "../helpers/http"

jest.setTimeout(180 * 1000)

const DESIGN = {
  type: "email",
  version: 1,
  blocks: [
    { kind: "header", id: "head1" },
    { kind: "heading", id: "ttl1", text: "Merhaba {ad} <b>" },
    {
      kind: "text",
      id: "txt1",
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "{mağaza_adı} indirimde." }] },
        ],
      },
    },
    { kind: "button", id: "btn1", label: "Alışverişe başla", href: "/indirim" },
  ],
}

interface Campaign {
  id: string
  body: { type: string; blocks: { kind: string }[] }
}

interface Rendered {
  subject: string
  html: string
  text: string
  bytes: number
  clipped: boolean
  message?: string
}

/** docs/27 M3: a block e-mail saved, previewed and rendered live; what it may not hold refused. */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const http = api as HttpClient
    let admin: Awaited<ReturnType<typeof createAdminUser>>

    const settings = () =>
      getContainer().resolve<PlatformSettingsModuleService>(PLATFORM_SETTINGS_MODULE)
    const post = <T>(path: string, body: unknown, headers = admin.headers) =>
      settle(http.post<T & { message?: string }>(`/admin/bulk-messages${path}`, body, { headers }))
    const get = <T>(path: string) =>
      settle(http.get<T>(`/admin/bulk-messages${path}`, { headers: admin.headers }))

    const draft = async () => {
      const { data, status } = await post<{ campaign: Campaign }>("", {
        name: "Kış bloğu",
        channel: "email",
        audience: [{ kind: "all_consented" }],
        subject: "{ad}, kış indirimi",
        body: DESIGN,
      })
      expect(status).toBe(201)
      return data.campaign
    }

    beforeEach(async () => {
      const container = getContainer()
      admin = await createAdminUser(http, container)
      await container.resolve(Modules.USER).updateUsers({ id: admin.userId, first_name: "Selin" })
      await settings().setFeature("marketing.campaigns", true, null)
      await settings().saveSection("seo", { canonical_host: "magaza.example" }, null)
      await settings().saveSection("legal", { company_title: "Örnek Ticaret Ltd. Şti." }, null)
    })

    it("saves a block e-mail with its footer last, and previews it as it would go", async () => {
      const campaign = await draft()
      expect(campaign.body.type).toBe("email")
      expect(campaign.body.blocks.at(-1)?.kind).toBe("footer")
      const preview = await get<{ subject: string; html: string }>(`/${campaign.id}/preview`)
      expect(preview.status).toBe(200)
      expect(preview.data.subject).toBe("Selin, kış indirimi")
      expect(preview.data.html).toContain("Merhaba Selin &lt;b&gt;")
      expect(preview.data.html).toContain("Örnek Ticaret Ltd. Şti.")
      expect(preview.data.html).toContain("Bu iletileri almak istemiyorum")
      expect(preview.data.html).toContain("utm_campaign=")
      expect(preview.data.html).not.toContain("unsubscribe.invalid")
    })

    it("renders what is typed, unsaved, for the asking staff member", async () => {
      const campaign = await draft()
      const typed = {
        ...DESIGN,
        blocks: [...DESIGN.blocks, { kind: "divider", id: "div1" }, { kind: "spacer", id: "spc1" }],
      }
      const live = await post<Rendered>(`/${campaign.id}/render`, {
        subject: "Yeni konu",
        body: typed,
      })
      expect(live.status).toBe(200)
      expect(live.headers["cache-control"]).toBe("no-store")
      expect(live.data.subject).toBe("Yeni konu")
      expect(live.data.text).toContain("Alışverişe başla: https://magaza.example/indirim?")
      expect(live.data.bytes).toBeGreaterThan(1000)
      expect(live.data.clipped).toBe(false)
      // Nothing saved
      const stored = await get<{ campaign: Campaign }>(`/${campaign.id}`)
      expect(stored.data.campaign.body.blocks.some((each) => each.kind === "divider")).toBe(false)
    })

    it("refuses a script link, a picture from elsewhere, a product or a promotion not the shop's", async () => {
      const campaign = await draft()
      const withBlock = (block: unknown) => ({ ...DESIGN, blocks: [...DESIGN.blocks, block] })
      const script = await post(`/${campaign.id}/render`, {
        body: withBlock({ kind: "button", id: "btn2", label: "x", href: "javascript:alert(1)" }),
      })
      expect(script.status).toBe(400)
      const picture = await post(`/${campaign.id}/render`, {
        body: withBlock({ kind: "image", id: "img1", src: "https://evil.example/a.png", alt: "a" }),
      })
      expect([picture.status, picture.data.message]).toEqual([400, "content.image_unknown"])
      const product = await post(`/${campaign.id}/render`, {
        body: withBlock({
          kind: "products",
          id: "prd1",
          product_ids: ["prod_01JABCDEFGHJKMNPQRSTVWXYZ0"],
        }),
      })
      expect([product.status, product.data.message]).toEqual([400, "email_design.product_unknown"])
      const coupon = await post(`/${campaign.id}/render`, {
        body: withBlock({
          kind: "coupon",
          id: "cpn1",
          promotion_id: "promo_01JABCDEFGHJKMNPQRSTVWXYZ0",
        }),
      })
      expect([coupon.status, coupon.data.message]).toEqual([400, "email_design.coupon_unknown"])
      const raw = await post(`/${campaign.id}/render`, {
        body: withBlock({ kind: "html", id: "raw1", html: "<script></script>" }),
      })
      expect(raw.status).toBe(400)
    })

    it("is for those who write campaigns", async () => {
      const campaign = await draft()
      const operations = await createAdminUser(http, getContainer(), "operations")
      const refused = await post(`/${campaign.id}/render`, { body: DESIGN }, operations.headers)
      expect(refused.status).toBe(403)
    })
  },
})

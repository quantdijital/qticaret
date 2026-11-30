import { EMAIL_DESIGN_DEFAULTS } from "../../../lib/email-design/brand"
import { starterDesign } from "../../../lib/email-design/transactional"
import { MESSAGE_TEMPLATES } from "../../../lib/messaging/templates"
import { isBodyPart } from "../../../lib/messaging/templates/parts"
import type { Brand } from "../../../lib/messaging/templates"
import { PLATFORM_SETTINGS_MODULE } from "../../../modules/platform-settings"
import {
  bodyTemplate,
  checkTemplateBody,
  designedEmail,
  requireBodyTemplate,
} from "../template-body"

/**
 * docs/27 M3 (transactional bodies): which messages a shop may lay out,
 * what a save refuses, and that a send with a saved layout draws it while
 * one without (or with a layout gone stale) sends the classic e-mail.
 */

const brand: Brand = {
  shopName: "Örnek Mağaza",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "destek@magaza.example",
  contactPhone: null,
  storefrontUrl: "https://magaza.example",
}

const SECTIONS: Record<string, unknown> = {
  email_design: EMAIL_DESIGN_DEFAULTS,
  legal: { same_as: [] },
}

const container = {
  resolve: (key: string) => {
    if (key !== PLATFORM_SETTINGS_MODULE) {
      throw new Error(`unexpected ${key}`)
    }
    return { getSection: (name: string) => Promise.resolve(SECTIONS[name]) }
  },
}

const errorOf = async (run: () => Promise<unknown>): Promise<string | null> => {
  try {
    await run()
    return null
  } catch (error) {
    return (error as { safeMessage?: string }).safeMessage ?? String(error)
  }
}

describe("bodyTemplate", () => {
  it("offers the four order e-mails first, and nothing commercial", () => {
    for (const name of ["order.placed", "order.shipped", "order.delivered", "order.invoiced"]) {
      expect(bodyTemplate(name)?.name).toBe(name)
    }
    expect(bodyTemplate("automation.welcome")).toBeNull()
    // The double opt-in's words are its proof (İYS): its layout stays the platform's
    expect(bodyTemplate("consent.confirm")).toBeNull()
    expect(bodyTemplate("cart.reminder")).toBeNull()
    expect(bodyTemplate("staff.new_order")).toBeNull()
    expect(bodyTemplate("constructor")).toBeNull()
  })

  it("offers every other transactional customer e-mail, each part known and named once", () => {
    const names = [
      "order.access_link",
      "order.note",
      "booking.confirmed",
      "booking.reminder",
      "booking.cancelled",
      "booking.departure_cancelled",
      "return.requested",
      "return.approved",
      "return.refunded",
      "return.refused",
      "return.canceled",
      "account.password_reset",
      "account.verify_email",
      "account.migration_invite",
      "payment.failed",
      "gift_card.issued",
      "stock.alert_confirm",
      "stock.back_in_stock",
      "payment_link.sent",
    ]
    for (const name of names) {
      const parts = bodyTemplate(name)?.body.names ?? []
      expect([name, parts[0]]).toEqual([name, "message"])
      expect(new Set(parts).size).toBe(parts.length)
      expect(parts.every((part) => isBodyPart(part))).toBe(true)
    }
  })

  it("refuses a layout for one without parts", async () => {
    expect(await errorOf(() => Promise.resolve(requireBodyTemplate("consent.confirm")))).toBe(
      "email_design.body_not_editable"
    )
  })
})

describe("checkTemplateBody", () => {
  const placed = requireBodyTemplate("order.placed")
  const starter = starterDesign(placed.body.names)

  it("takes the starter layout", async () => {
    await expect(checkTemplateBody(container, placed, starter)).resolves.toMatchObject({
      type: "email",
    })
  })

  it("refuses a coupon block: an order e-mail carries no advertisement", async () => {
    const coupon = { kind: "coupon", id: "cpn1", promotion_id: null, title: null, note: null }
    const body = { ...starter, blocks: [coupon, ...starter.blocks] }
    expect(await errorOf(() => checkTemplateBody(container, placed, body))).toBe(
      "email_design.commercial_block"
    )
  })

  it("refuses a layout with the order summary removed", async () => {
    const body = {
      ...starter,
      blocks: starter.blocks.filter((each) => !("part" in each && each.part === "order_summary")),
    }
    expect(await errorOf(() => checkTemplateBody(container, placed, body))).toBe(
      "email_design.system_block_missing"
    )
  })

  it("refuses a token the template does not offer", async () => {
    const body = {
      ...starter,
      blocks: [{ kind: "heading", id: "own1", text: "{ad}" }, ...starter.blocks],
    }
    expect(await errorOf(() => checkTemplateBody(container, placed, body))).toBe(
      "messaging.template_token_unknown"
    )
  })
})

describe("designedEmail", () => {
  const template = MESSAGE_TEMPLATES["order.shipped"]
  const names = template.body?.names ?? []
  const input = {
    name: "order.shipped",
    vars: template.sample,
    brand,
    own: {},
    locale: "tr" as const,
  }

  it("draws the saved layout: MJML's markup, the tracking link in it", async () => {
    const mail = await designedEmail(container, { ...input, stored: starterDesign(names) })
    expect(mail?.html).toContain("mj-column")
    expect(mail?.html).toContain(template.sample.trackingUrl ?? "missing")
    expect(mail?.subject).toBe(template.email?.(template.sample, brand).subject)
  })

  it.each([
    ["payment_link.sent", "https://magaza.example/ode/"],
    ["account.password_reset", "sifre-yenile#token=ornek"],
    ["return.approved", "48213"],
    ["gift_card.issued", "GIFT-ABCD-EFGH-JKLM-NPQR"],
    ["booking.confirmed", "Kapadokya turu"],
  ])("draws %s's own parts in its starter layout", async (name, expected) => {
    const each = MESSAGE_TEMPLATES[name as keyof typeof MESSAGE_TEMPLATES]
    const mail = await designedEmail(container, {
      ...input,
      name,
      vars: each.sample,
      stored: starterDesign(each.body?.names ?? []),
    })
    expect(mail?.html).toContain(expected)
  })

  it("sends the classic e-mail (null) without a layout, or with one the template no longer takes", async () => {
    expect(await designedEmail(container, { ...input, stored: null })).toBeNull()
    const placed = starterDesign(MESSAGE_TEMPLATES["order.placed"].body?.names ?? [])
    expect(await designedEmail(container, { ...input, stored: placed })).toBeNull()
    expect(
      await designedEmail(container, {
        ...input,
        name: "cart.reminder",
        stored: starterDesign(names),
      })
    ).toBeNull()
  })
})

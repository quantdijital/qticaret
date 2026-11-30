import path from "node:path"
import { LOCKED_BODY_TEMPLATES } from "../../../lib/messaging/locked-bodies"
import { starterDesign } from "../../../lib/email-design/transactional"
import { MESSAGE_TEMPLATES } from "../../../lib/messaging/templates"
import type { Brand } from "../../../lib/messaging/templates"
import { bodyTemplate, designedEmail, requireBodyTemplate } from "../template-body"

/**
 * PR #584 security review (O1, B1): the e-mails with a one-time link or
 * code anyone can have sent never take the shop's own blocks. Their parts
 * stay (the classic e-mail is drawn from them), the block editor is
 * closed, and a layout stored for one is ignored when it goes.
 */

const brand: Brand = {
  shopName: "Örnek Mağaza",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "destek@magaza.example",
  contactPhone: null,
  storefrontUrl: "https://magaza.example",
}

// Never reached: a locked template stops before anything is resolved
const container = {
  resolve: (key: string): never => {
    throw new Error(`unexpected ${key}`)
  },
}

const CONTRACT_FILE = path.resolve(
  __dirname,
  "../../../../../../packages/types/src/email-layout.ts"
)

const templateOf = (name: string) => MESSAGE_TEMPLATES[name as keyof typeof MESSAGE_TEMPLATES]

describe("LOCKED_BODY_TEMPLATES", () => {
  it("names the security e-mails, each a real template with parts and editable words", () => {
    expect([...LOCKED_BODY_TEMPLATES].sort()).toEqual([
      "account.password_reset",
      "account.verify_email",
      "order.access_link",
      "payment_link.sent",
      "stock.alert_confirm",
    ])
    // The panel reads the same list from `@qticaret/types` to say why
    const contract = jest.requireActual<Record<string, unknown>>(CONTRACT_FILE)
    expect(contract["LOCKED_BODY_TEMPLATES"]).toEqual(LOCKED_BODY_TEMPLATES)
    for (const name of LOCKED_BODY_TEMPLATES) {
      const template = templateOf(name)
      // The lock is the only reason the editor is closed: words stay editable
      expect([name, Boolean(template.body), Boolean(template.editable)]).toEqual([name, true, true])
    }
  })

  it.each([...LOCKED_BODY_TEMPLATES])("closes %s's block editor and refuses a save", (name) => {
    expect(bodyTemplate(name)).toBeNull()
    let refusal: string | null = null
    try {
      requireBodyTemplate(name)
    } catch (error) {
      refusal = (error as { safeMessage?: string }).safeMessage ?? String(error)
    }
    expect(refusal).toBe("email_design.body_not_editable")
  })

  it.each([...LOCKED_BODY_TEMPLATES])(
    "sends %s's classic e-mail even with a layout stored",
    async (name) => {
      const template = templateOf(name)
      const mail = await designedEmail(container, {
        name,
        stored: starterDesign(template.body?.names ?? []),
        vars: template.sample,
        brand,
        own: {},
        locale: "tr",
      })
      expect(mail).toBeNull()
    }
  )

  it("leaves {ödeme_bağlantısı} to no e-mail layout: only the payment link offers it", () => {
    const offering = Object.keys(MESSAGE_TEMPLATES).filter(
      (name) => "ödeme_bağlantısı" in (templateOf(name).editable?.tokens ?? {})
    )
    expect(offering).toEqual(["payment_link.sent"])
    expect(offering.filter((name) => bodyTemplate(name))).toEqual([])
  })

  it("keeps the order e-mails open: their order link is a lasting access key, not one-time", () => {
    for (const name of ["order.placed", "order.shipped", "order.delivered", "order.invoiced"]) {
      expect(bodyTemplate(name)?.name).toBe(name)
    }
  })
})

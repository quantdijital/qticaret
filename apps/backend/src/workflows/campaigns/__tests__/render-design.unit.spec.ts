import { MESSAGE_TEMPLATES } from "../../../lib/messaging/templates"
import type { Brand } from "../../../lib/messaging/templates"
import { UNSUBSCRIBE_SLOT } from "../../../lib/email-design/slots"
import { personalise, renderCampaign } from "../prepare"
import type { PreparedCampaign } from "../prepare"

const brand: Brand = {
  shopName: "Örnek Mağaza",
  logoUrl: null,
  color: "#111827",
  contactEmail: "destek@magaza.example",
  contactPhone: null,
  storefrontUrl: "https://magaza.example",
}

const classic: PreparedCampaign = {
  subject: "Kış indirimi",
  preheader: "",
  blocks: [{ kind: "rich", runs: [{ text: "Merhaba {ad}" }] }],
  legal: null,
  sms: "",
}

const designed: PreparedCampaign = {
  ...classic,
  blocks: [],
  design: {
    html: `<p>Merhaba {ad}</p><a href="${UNSUBSCRIBE_SLOT}">Çık</a>`,
    text: `Merhaba {ad}\n\nÇık: ${UNSUBSCRIBE_SLOT}`,
    bytes: 60,
    clipped: false,
  },
}

const LEAVE = "https://magaza.example/abonelik/cik?t=abc"

describe("a campaign's block e-mail as the template sends it (docs/27 M3)", () => {
  it("takes the compiled HTML with the recipient's name and way out in their slots", () => {
    const rendered = renderCampaign("email", personalise(designed, "Selin & Can"), brand, LEAVE)
    if (rendered.channel !== "email") {
      throw new Error("expected an e-mail")
    }
    expect(rendered.email.html).toBe(`<p>Merhaba Selin &amp; Can</p><a href="${LEAVE}">Çık</a>`)
    expect(rendered.email.text).toBe(`Merhaba Selin & Can\n\nÇık: ${LEAVE}`)
    expect(rendered.email.subject).toBe("Kış indirimi")
  })

  it("marks a test send's subject as before", () => {
    const vars = personalise(designed, null, true)
    const email = MESSAGE_TEMPLATES["marketing.campaign"].email?.(vars, brand, {
      unsubscribeUrl: LEAVE,
    })
    expect(email?.subject).toBe("[Deneme] Kış indirimi")
  })

  it("leaves the older body to the classic layout, unchanged", () => {
    const vars = personalise(classic, "Selin")
    expect(vars.design).toBeNull()
    const rendered = renderCampaign("email", vars, brand, LEAVE)
    if (rendered.channel !== "email") {
      throw new Error("expected an e-mail")
    }
    expect(rendered.email.html).toContain("Merhaba Selin")
    expect(rendered.email.html).toContain("<!doctype html>")
  })
})

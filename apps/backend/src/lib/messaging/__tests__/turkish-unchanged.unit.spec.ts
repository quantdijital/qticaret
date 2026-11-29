import { createHash } from "node:crypto"
import { MESSAGE_TEMPLATES } from "../templates"
import type { Brand, EmailContext, MessageTemplate } from "../templates"

/**
 * docs/24 §3 E (E2): a Turkish order's messages stay as they were, byte for
 * byte. Every template is rendered on each of its channels from its sample
 * and from variants that walk its branches (each top-level flag flipped,
 * the other kind and way to pay, links present, the shop's own words); the
 * snapshot was written before English came in and must not move.
 */

const brand: Brand = {
  shopName: "Örnek Mağaza",
  logoUrl: null,
  color: "#2f6feb",
  contactEmail: "destek@magaza.example",
  contactPhone: "+905321234567",
  storefrontUrl: "https://magaza.example",
}

type Vars = Record<string, unknown>

const LINKS = ["orderUrl", "voucherUrl", "cartUrl", "url", "trackingUrl", "shopUrl"]

/** The sample and the variants that reach the template's other branches. */
function variantsOf(sample: Vars): [string, Vars][] {
  const variants: [string, Vars][] = [["sample", sample]]
  for (const [key, value] of Object.entries(sample)) {
    if (typeof value === "boolean") {
      variants.push([`${key}=${String(!value)}`, { ...sample, [key]: !value }])
    }
    if (value === null && LINKS.includes(key)) {
      variants.push([`${key}=set`, { ...sample, [key]: "https://magaza.example/sayfa" }])
    }
  }
  if (sample["kind"] === "return" || sample["kind"] === "exchange") {
    variants.push([
      "kind=other",
      { ...sample, kind: sample["kind"] === "return" ? "exchange" : "return" },
    ])
  }
  if (typeof sample["payment"] === "string") {
    for (const payment of ["card", "cash_on_delivery", "bank_transfer"]) {
      variants.push([`payment=${payment}`, { ...sample, payment }])
    }
  }
  if ("ships" in sample || "payment" in sample) {
    variants.push(["ships=false", { ...sample, ships: false }])
  }
  return variants
}

const sha = (value: string) => createHash("sha256").update(value).digest("hex")

function rendered(template: MessageTemplate<unknown>, vars: Vars, context: EmailContext) {
  const out: Record<string, unknown> = {}
  if (template.channels.includes("email") && template.email) {
    const mail = template.email(vars, brand, context)
    out["subject"] = mail.subject
    out["text"] = mail.text
    out["html_sha256"] = sha(mail.html)
  }
  if (template.channels.includes("sms") && template.sms) {
    out["sms"] = template.sms(vars, brand, context.own)
  }
  return out
}

const templates = Object.values(MESSAGE_TEMPLATES) as MessageTemplate<unknown>[]

describe.each(templates.map((template) => [template.name, template] as const))(
  "Turkish %s",
  (_name, template) => {
    it("renders as it did before English came in", () => {
      const context: EmailContext = { unsubscribeUrl: "https://magaza.example/izin/abc" }
      const out = Object.fromEntries(
        variantsOf(template.sample as Vars).map(([label, vars]) => [
          label,
          rendered(template, vars, context),
        ])
      )
      expect(out).toMatchSnapshot()
    })

    it("keeps the shop's own Turkish words as before", () => {
      if (!template.editable) {
        return
      }
      const own = Object.fromEntries(
        Object.keys(template.editable.fields).map((field) => [
          field,
          `Kendi metnimiz {mağaza_adı} ${field}`,
        ])
      )
      const context: EmailContext = { unsubscribeUrl: null, own }
      expect(rendered(template, template.sample as Vars, context)).toMatchSnapshot()
    })
  }
)

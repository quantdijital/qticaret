import { addressOnDomain, dnsRecordsFor, sendingDomainOf } from "../dns-records"
import { provisionSender, teardownSender } from "../provision"
import { createFakeSes } from "../ses-fake"
import type { SesAccount } from "../ses-api"

const ACCOUNT: SesAccount = {
  region: "eu-central-1",
  accountId: "123456789012",
  configurationSets: { transactional: "transactional", marketing: "marketing" },
}
const SETUP = { tenantName: "qt-ten_01shop", domain: "shop.com.tr" }
const ID_ARN = "arn:aws:ses:eu-central-1:123456789012:identity/shop.com.tr"
const TX_ARN = "arn:aws:ses:eu-central-1:123456789012:configuration-set/transactional"
const MK_ARN = "arn:aws:ses:eu-central-1:123456789012:configuration-set/marketing"

describe("provisionSender (docs/27 M1)", () => {
  it("makes the tenant, the identity with its MAIL FROM, and three associations", async () => {
    const ses = createFakeSes()
    const sender = await provisionSender(ses, ACCOUNT, SETUP, () => undefined)
    expect([...ses.tenants]).toEqual(["qt-ten_01shop"])
    expect(ses.identities.get("shop.com.tr")?.mailFrom).toBe("bounce.shop.com.tr")
    expect([...ses.associations].sort()).toEqual(
      [ID_ARN, TX_ARN, MK_ARN].map((arn) => `qt-ten_01shop|${arn}`).sort()
    )
    expect(sender.records.map((record) => record.purpose)).toEqual([
      "dkim",
      "dkim",
      "dkim",
      "mail_from_mx",
      "mail_from_spf",
      "dmarc",
    ])
  })

  it("undoes what it made, last first, when a step fails; the error goes on", async () => {
    const ses = createFakeSes()
    ses.failNext("associate")
    await expect(provisionSender(ses, ACCOUNT, SETUP, () => undefined)).rejects.toThrow(
      "associate failed"
    )
    expect(ses.tenants.size).toBe(0)
    expect(ses.identities.size).toBe(0)
    expect(ses.associations.size).toBe(0)
  })

  it("reports an undo that fails, and still undoes the rest", async () => {
    const ses = createFakeSes()
    const failed: string[] = []
    ses.failNext("setMailFrom")
    ses.failNext("deleteIdentity")
    await expect(
      provisionSender(ses, ACCOUNT, SETUP, (step) => {
        failed.push(step)
      })
    ).rejects.toThrow("setMailFrom failed")
    expect(failed).toEqual(["identity"])
    expect(ses.tenants.size).toBe(0)
  })

  it("tears a whole setup down (the workflow's compensation)", async () => {
    const ses = createFakeSes()
    await provisionSender(ses, ACCOUNT, SETUP, () => undefined)
    await teardownSender(ses, ACCOUNT, SETUP, () => undefined)
    expect(ses.tenants.size + ses.identities.size + ses.associations.size).toBe(0)
  })
})

describe("the sender's domain and records", () => {
  it("gives SES's DKIM CNAMEs and the MAIL FROM's MX and SPF", () => {
    const records = dnsRecordsFor("shop.com.tr", ["abc"], "eu-central-1")
    expect(records).toContainEqual({
      type: "CNAME",
      name: "abc._domainkey.shop.com.tr",
      value: "abc.dkim.amazonses.com",
      purpose: "dkim",
    })
    expect(records).toContainEqual({
      type: "MX",
      name: "bounce.shop.com.tr",
      value: "10 feedback-smtp.eu-central-1.amazonses.com",
      purpose: "mail_from_mx",
    })
  })

  it.each([
    ["Shop.Com.TR.", "shop.com.tr"],
    ["news.shop.com", "news.shop.com"],
    ["localhost", null],
    ["10.0.0.1", null],
    ["shop..com", null],
    ["-shop.com", null],
  ])("reads %s as %s", (raw, domain) => {
    expect(sendingDomainOf(raw)).toBe(domain)
  })

  it("puts an address on the domain or a subdomain only", () => {
    expect(addressOnDomain("a@shop.com", "shop.com")).toBe(true)
    expect(addressOnDomain("a@news.shop.com", "shop.com")).toBe(true)
    expect(addressOnDomain("a@SHOP.COM", "shop.com")).toBe(true)
    expect(addressOnDomain("a@evilshop.com", "shop.com")).toBe(false)
    expect(addressOnDomain("a@shop.com.evil", "shop.com")).toBe(false)
    expect(addressOnDomain("shop.com", "shop.com")).toBe(false)
  })
})

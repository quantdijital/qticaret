import { forwardingSetup, forwardingTenantName, resetForwardingSetup } from "../env"
import { attachToForwardingTenant, detachFromForwardingTenant } from "../ses-tenant"
import type { ForwardingTenant } from "../ses-tenant"
import { provisionSender } from "../../email-relay/provision"
import { retireSender } from "../../email-relay/retire"
import type { SesAccount } from "../../email-relay/ses-api"
import { createFakeSes } from "../../email-relay/ses-fake"
import type { FakeSes } from "../../email-relay/ses-fake"
import { EMAIL_FORWARDING_ENV } from "../env"

const ACCOUNT: SesAccount = {
  region: "eu-central-1",
  accountId: "123456789012",
  configurationSets: { transactional: "transactional", marketing: "marketing" },
}
const DOMAIN = "shop.com.tr"
const SHOP_TENANT = "qt-ten_01shop"
const IDENTITY = `arn:aws:ses:eu-central-1:123456789012:identity/${DOMAIN}`
const SET = "arn:aws:ses:eu-central-1:123456789012:configuration-set/forwarding"

let ses: FakeSes
const link = (): ForwardingTenant => ({
  ses,
  account: ACCOUNT,
  tenantName: "qt-forwarding",
  configurationSet: "forwarding",
})

beforeEach(async () => {
  ses = createFakeSes()
  await provisionSender(ses, ACCOUNT, { tenantName: SHOP_TENANT, domain: DOMAIN }, () => undefined)
})

describe("the forwarding tenant (docs/27 M6, review O5)", () => {
  it("makes the tenant, associates the set and the identity, and says it made it", async () => {
    expect(await attachToForwardingTenant(link(), DOMAIN)).toBe(true)
    expect(ses.tenants.has("qt-forwarding")).toBe(true)
    expect(ses.associations.has(`qt-forwarding|${SET}`)).toBe(true)
    expect(ses.associations.has(`qt-forwarding|${IDENTITY}`)).toBe(true)
    // The shop's own tenant keeps its identity: one resource, two tenants
    expect(ses.associations.has(`${SHOP_TENANT}|${IDENTITY}`)).toBe(true)
  })

  it("keeps no suppression of SES's own on the forwarding tenant (PR #582 review O-1)", async () => {
    await attachToForwardingTenant(link(), DOMAIN)
    expect(ses.tenantSuppression.get("qt-forwarding")).toEqual([])
    expect(ses.tenantSuppression.get(SHOP_TENANT)).toEqual(["BOUNCE", "COMPLAINT"])
  })

  it("again changes nothing and says the identity was there already", async () => {
    await attachToForwardingTenant(link(), DOMAIN)
    const before = new Set(ses.associations)
    expect(await attachToForwardingTenant(link(), DOMAIN)).toBe(false)
    expect(ses.associations).toEqual(before)
  })

  it("detaches the identity only: the shared configuration set stays for other shops", async () => {
    await attachToForwardingTenant(link(), DOMAIN)
    await attachToForwardingTenant(link(), "other.example")
    await detachFromForwardingTenant(link(), DOMAIN)
    expect(ses.associations.has(`qt-forwarding|${IDENTITY}`)).toBe(false)
    expect(ses.associations.has(`qt-forwarding|${SET}`)).toBe(true)
    expect(
      ses.associations.has(
        "qt-forwarding|arn:aws:ses:eu-central-1:123456789012:identity/other.example"
      )
    ).toBe(true)
    // Not there: done all the same
    await expect(detachFromForwardingTenant(link(), DOMAIN)).resolves.toBeUndefined()
  })

  it("a failed association throws (the workflow undoes what came before)", async () => {
    ses.failNext("ensureAssociated")
    await expect(attachToForwardingTenant(link(), DOMAIN)).rejects.toThrow("ensureAssociated")
  })
})

describe("teardown with forwarding on", () => {
  const forget = () => Promise.resolve()

  it("takes the identity off the forwarding tenant first, then the rest", async () => {
    await attachToForwardingTenant(link(), DOMAIN)
    const outcome = await retireSender({
      ses: { api: ses, account: ACCOUNT },
      sender: { domain: DOMAIN, sesTenantName: SHOP_TENANT },
      forwardingTenant: "qt-forwarding",
      forget,
    })
    expect(outcome).toEqual({ kind: "retired" })
    expect(ses.identities.has(DOMAIN)).toBe(false)
    expect(ses.tenants.has(SHOP_TENANT)).toBe(false)
    // The platform's tenant and its shared set stay
    expect(ses.tenants.has("qt-forwarding")).toBe(true)
    expect([...ses.associations]).toEqual([`qt-forwarding|${SET}`])
  })

  it("without that, the identity is not deleted (still associated)", async () => {
    await attachToForwardingTenant(link(), DOMAIN)
    const outcome = await retireSender({
      ses: { api: ses, account: ACCOUNT },
      sender: { domain: DOMAIN, sesTenantName: SHOP_TENANT },
      forget,
    })
    expect(outcome).toEqual({ kind: "kept", failed: ["identity"] })
  })

  it("keeps everything when the forwarding detach fails; again finishes it", async () => {
    await attachToForwardingTenant(link(), DOMAIN)
    const deps = {
      ses: { api: ses, account: ACCOUNT },
      sender: { domain: DOMAIN, sesTenantName: SHOP_TENANT },
      forwardingTenant: "qt-forwarding",
      forget,
    }
    ses.failNext("disassociate")
    expect(await retireSender(deps)).toEqual({ kind: "kept", failed: ["forwarding_tenant"] })
    expect(ses.tenants.has(SHOP_TENANT)).toBe(true)
    expect(ses.identities.has(DOMAIN)).toBe(true)
    expect(await retireSender(deps)).toEqual({ kind: "retired" })
  })
})

describe("SES_FORWARDING_TENANT", () => {
  afterEach(() => {
    resetForwardingSetup()
  })

  it("defaults to qt-forwarding and is read from the environment", () => {
    expect(forwardingTenantName({})).toBe("qt-forwarding")
    expect(forwardingTenantName({ SES_FORWARDING_TENANT: "fwd" })).toBe("fwd")
    expect(
      forwardingSetup({ CP_EMAIL_SES: "fake", SES_FORWARDING_TENANT: "fwd" })?.tenantName
    ).toBe("fwd")
  })

  it("is never a shop's own tenant name", () => {
    const schema = EMAIL_FORWARDING_ENV.SES_FORWARDING_TENANT
    expect(schema.safeParse("qt-forwarding").success).toBe(true)
    expect(schema.safeParse("qt-ten_01shop").success).toBe(false)
    expect(schema.safeParse("bad name").success).toBe(false)
  })
})

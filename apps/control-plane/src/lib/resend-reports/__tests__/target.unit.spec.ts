import { resendEvent } from "@qticaret/server-kit"
import { hostTag, reportTenant, shopCodeOfHostTag } from "../target"

const TENANT = "ten_01JCP0TEST0000000000000000"

const event = (tags?: Record<string, string>) =>
  resendEvent.parse({
    type: "email.bounced",
    data: { to: "a@example.com", ...(tags ? { tags } : {}) },
  })

function containerWith(rows: Record<string, unknown>[]) {
  const listTenants = jest.fn((filter: Record<string, string>) =>
    Promise.resolve(
      rows.filter((row) => Object.entries(filter).every(([key, value]) => row[key] === value))
    )
  )
  return { container: { resolve: () => ({ listTenants }) }, listTenants }
}

const shop = (overrides: Record<string, unknown> = {}) => ({
  id: TENANT,
  slug: "atolye",
  status: "active",
  purged_at: null,
  api_base_url: "http://s100001.tenants.internal:9000",
  ...overrides,
})

describe("shopCodeOfHostTag", () => {
  it("reads the shop code from a legacy tag (its panel's host)", () => {
    expect(hostTag("atolye.qticaret.net")).toBe("atolye_qticaret_net")
    expect(shopCodeOfHostTag("atolye_qticaret_net", "qticaret.net")).toBe("atolye")
    expect(shopCodeOfHostTag("bicak-evi_qticaret_net", "qticaret.net")).toBe("bicak-evi")
  })

  it("refuses another domain's tag or a code that is not one", () => {
    expect(shopCodeOfHostTag("atolye_example_com", "qticaret.net")).toBeNull()
    expect(shopCodeOfHostTag("_qticaret_net", "qticaret.net")).toBeNull()
    expect(shopCodeOfHostTag("a_b_qticaret_net", "qticaret.net")).toBeNull()
    expect(shopCodeOfHostTag("localhost_9000", "localhost")).toBeNull()
  })
})

describe("reportTenant (adr/0036 Ek 2026-12-11)", () => {
  it("finds the shop by its id tag, else by its legacy host tag", async () => {
    const { container, listTenants } = containerWith([shop()])
    const target = {
      ok: true,
      tenantId: TENANT,
      apiBaseUrl: "http://s100001.tenants.internal:9000",
    }

    expect(await reportTenant(container, event({ tenant_id: TENANT }), "qticaret.net")).toEqual(
      target
    )
    expect(listTenants).toHaveBeenLastCalledWith({ id: TENANT }, { take: 1 })
    expect(
      await reportTenant(container, event({ tenant: "atolye_qticaret_net" }), "qticaret.net")
    ).toEqual(target)
    expect(listTenants).toHaveBeenLastCalledWith({ slug: "atolye" }, { take: 1 })
  })

  it("says why a report reaches no shop", async () => {
    const reason = async (rows: Record<string, unknown>[], tags?: Record<string, string>) => {
      const result = await reportTenant(containerWith(rows).container, event(tags), "qticaret.net")
      return result.ok ? "ok" : result.reason
    }

    expect(await reason([shop()])).toBe("no_tag")
    expect(await reason([shop()], { tenant_id: "../admin" })).toBe("tag_invalid")
    expect(await reason([shop()], { tenant: "localhost" })).toBe("tag_invalid")
    expect(await reason([], { tenant_id: TENANT })).toBe("tenant_unknown")
    expect(await reason([shop({ status: "closed" })], { tenant_id: TENANT })).toBe("tenant_closed")
    expect(await reason([shop({ purged_at: new Date() })], { tenant_id: TENANT })).toBe(
      "tenant_closed"
    )
    expect(await reason([shop({ api_base_url: null })], { tenant_id: TENANT })).toBe("no_target")
  })
})

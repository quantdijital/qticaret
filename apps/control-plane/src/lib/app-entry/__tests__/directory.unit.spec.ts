import { createHmac } from "node:crypto"
import {
  MemoryNonceStore,
  generateEd25519KeyPair,
  parseSigningKey,
  publicKeyFromRaw,
  signRequest,
  verifySignedRequest,
} from "@qticaret/server-kit"
import {
  STAFF_DIRECTORY_MAX_EMAILS,
  STAFF_DIRECTORY_PATH,
  parseStaffAppOrigins,
} from "@qticaret/types/control-plane"
import { checkStaffDirectory } from "../directory"
import { entryShopOf } from "../shops"
import type { EntryTenant } from "../shops"

const TENANT = "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0V"
const OTHER = "ten_01JQ8Z5X7K3M4N5P6Q7R8S9T0W"
const NOW = new Date("2026-12-11T10:00:00.000Z")
const KEY = Buffer.alloc(32, 9)
const hash = (email: string) =>
  createHmac("sha256", KEY).update(email.trim().toLowerCase()).digest("hex")

const report = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    tenant_id: TENANT,
    sent_at: NOW.toISOString(),
    emails: ["sahip@atolye.test", "Depo@Atolye.test", "depo@atolye.test"],
    ...over,
  })

describe("the shop's staff directory report (adr/0094 Ek 2026-12-11 §5)", () => {
  it("takes the signer's own set as keyed hashes, each address once", () => {
    const checked = checkStaffDirectory(report(), TENANT, NOW, hash)
    expect(checked).toEqual({
      ok: true,
      emailHashes: [hash("sahip@atolye.test"), hash("depo@atolye.test")],
      reportedAt: NOW.toISOString(),
    })
    // No address goes further than this check
    expect(JSON.stringify(checked)).not.toContain("atolye.test")
  })

  it("refuses another shop's set, a stale one and anything off the contract", () => {
    expect(checkStaffDirectory(report(), OTHER, NOW, hash)).toMatchObject({
      ok: false,
      status: 403,
      message: "staff_directory.wrong_tenant",
    })
    const late = new Date(NOW.getTime() - 6 * 60_000).toISOString()
    expect(checkStaffDirectory(report({ sent_at: late }), TENANT, NOW, hash)).toMatchObject({
      status: 400,
      message: "staff_directory.stale",
    })
    for (const bad of [
      "not json",
      report({ version: 2 }),
      report({ emails: ["not-an-address"] }),
      report({ names: ["Ayşe"] }),
      report({
        emails: Array.from(
          { length: STAFF_DIRECTORY_MAX_EMAILS + 1 },
          (_, i) => `p${String(i)}@x.test`
        ),
      }),
    ]) {
      expect(checkStaffDirectory(bad, TENANT, NOW, hash)).toMatchObject({
        status: 400,
        message: "staff_directory.invalid",
      })
    }
  })

  it("is verified as signed by the shop: a PUT over its exact bytes, once", async () => {
    const pair = generateEd25519KeyPair()
    const signer = parseSigningKey(pair.seed, "TENANT_SIGNING_KEY")
    const stranger = parseSigningKey(generateEd25519KeyPair().seed, "TENANT_SIGNING_KEY")
    const body = report()
    const nonces = new MemoryNonceStore()
    const options = {
      publicKey: (kid: string, tenantId: string) =>
        kid === pair.kid && tenantId === TENANT
          ? publicKeyFromRaw(Buffer.from(pair.publicKey, "base64url"))
          : undefined,
      nonces,
      now: () => NOW.getTime(),
    }
    const sign = (method: string, by = signer) =>
      signRequest({
        method,
        path: STAFF_DIRECTORY_PATH,
        tenantId: TENANT,
        body,
        signer: by,
        now: NOW.getTime(),
      })
    const headers = sign("PUT")
    const verify = (request: { method?: string; body?: string; headers?: typeof headers }) =>
      verifySignedRequest(
        {
          method: request.method ?? "PUT",
          path: STAFF_DIRECTORY_PATH,
          headers: request.headers ?? headers,
          body: request.body ?? body,
        },
        options
      )
    // A changed byte, another method, another key: refused before any nonce is spent
    await expect(verify({ body: body.replace("sahip", "sahte") })).resolves.toMatchObject({
      ok: false,
      code: "signature.invalid",
    })
    await expect(verify({ method: "POST" })).resolves.toMatchObject({ ok: false })
    await expect(verify({ headers: sign("PUT", stranger) })).resolves.toMatchObject({ ok: false })
    await expect(verify({})).resolves.toMatchObject({ ok: true, tenantId: TENANT })
    // The same request again: a replay
    await expect(verify({})).resolves.toMatchObject({ ok: false, code: "signature.replayed" })
  })
})

describe("a shop as the entry gate lists it", () => {
  const tenant: EntryTenant = {
    id: TENANT,
    slug: "atolye",
    shop_no: "482913",
    name: "Atölye Bıçak",
    status: "active",
  }
  const domain = () => "platform.example"

  it("names its code, its name and its panel, from the control plane's data", () => {
    expect(entryShopOf(tenant, "docker", null, domain)).toEqual({
      code: "atolye",
      name: "Atölye Bıçak",
      panel_url: "https://atolye.platform.example",
    })
    expect(entryShopOf(tenant, "local", 9201, domain)?.panel_url).toBe("http://localhost:10201")
    expect(entryShopOf({ ...tenant, status: "suspended" }, "docker", null, domain)).not.toBeNull()
  })

  it("leaves out a shop being set up, closing or closed, and one without a panel", () => {
    for (const status of ["provisioning", "closing", "closed"] as const) {
      expect(entryShopOf({ ...tenant, status }, "docker", null, domain)).toBeNull()
    }
    expect(entryShopOf(tenant, "local", null, domain)).toBeNull()
    expect(entryShopOf(tenant, "docker", null, () => "not a domain")).toBeNull()
  })
})

describe("STAFF_APP_ORIGINS", () => {
  it("takes the app's two origins only", () => {
    expect(parseStaffAppOrigins("capacitor://localhost")).toEqual(["capacitor://localhost"])
    expect(parseStaffAppOrigins(" capacitor://localhost , https://localhost ")).toEqual([
      "capacitor://localhost",
      "https://localhost",
    ])
    for (const bad of [
      "",
      "*",
      "http://localhost",
      "https://localhost:8443",
      "https://evil.example",
      "https://localhost,https://localhost",
      "capacitor://localhost,",
    ]) {
      expect(parseStaffAppOrigins(bad)).toBeNull()
    }
  })
})

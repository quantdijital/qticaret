import { STALE_CLAIM_MS } from "../../../modules/email-sending/service"
import { provisionSender } from "../provision"
import { ignoreMissing, retireSender } from "../retire"
import type { SesAccount } from "../ses-api"
import {
  SES_CALL_TIMEOUT_MS,
  SES_CONNECT_TIMEOUT_MS,
  SES_REQUEST_TIMEOUT_MS,
  sesClientConfig,
} from "../ses-client"
import { createFakeSes } from "../ses-fake"

const ACCOUNT: SesAccount = {
  region: "eu-central-1",
  accountId: "123456789012",
  configurationSets: { transactional: "transactional", marketing: "marketing" },
}
const SENDER = { domain: "shop.com.tr", sesTenantName: "qt-ten_01shop" }

async function provisioned() {
  const ses = createFakeSes()
  await provisionSender(
    ses,
    ACCOUNT,
    { tenantName: SENDER.sesTenantName, domain: SENDER.domain },
    () => undefined
  )
  return ses
}

describe("retireSender (removal and deletion, docs/27 M1)", () => {
  it("takes SES's side down, then forgets our record", async () => {
    const ses = await provisioned()
    const forget = jest.fn(() => Promise.resolve())
    const outcome = await retireSender({
      ses: { api: ses, account: ACCOUNT },
      sender: SENDER,
      forget,
    })
    expect(outcome).toEqual({ kind: "retired" })
    expect(ses.tenants.size).toBe(0)
    expect(ses.identities.size).toBe(0)
    expect(ses.associations.size).toBe(0)
    expect(forget).toHaveBeenCalledTimes(1)
  })

  it("keeps our record and names the failed step when SES fails; again finishes it", async () => {
    const ses = await provisioned()
    const forget = jest.fn(() => Promise.resolve())
    ses.failNext("deleteIdentity")
    const deps = { ses: { api: ses, account: ACCOUNT }, sender: SENDER, forget }
    expect(await retireSender(deps)).toEqual({ kind: "kept", failed: ["identity"] })
    expect(forget).not.toHaveBeenCalled()
    // The tenant still went (best effort); a second run finishes the rest
    expect(ses.tenants.size).toBe(0)
    expect(await retireSender(deps)).toEqual({ kind: "retired" })
    expect(ses.identities.size).toBe(0)
    expect(forget).toHaveBeenCalledTimes(1)
  })

  it("has nothing to do without a sender, and keeps the record when the relay is off", async () => {
    const forget = jest.fn(() => Promise.resolve())
    expect(await retireSender({ ses: null, sender: null, forget })).toEqual({ kind: "none" })
    expect(await retireSender({ ses: null, sender: SENDER, forget })).toEqual({
      kind: "kept",
      failed: ["relay_off"],
    })
    expect(forget).not.toHaveBeenCalled()
  })

  it("takes SES's not found as done and lets any other error through", async () => {
    const missing = Object.assign(new Error("gone"), { name: "NotFoundException" })
    await expect(ignoreMissing(() => Promise.reject(missing))).resolves.toBeUndefined()
    const throttled = Object.assign(new Error("slow"), { name: "TooManyRequestsException" })
    await expect(ignoreMissing(() => Promise.reject(throttled))).rejects.toBe(throttled)
  })
})

describe("sesClientConfig (review: a hung SES must not outlive a relay claim)", () => {
  it("bounds each attempt and the whole call well below the stale claim", () => {
    const config = sesClientConfig({
      region: "eu-central-1",
      accessKeyId: "a",
      secretAccessKey: "b",
    })
    expect(config.requestHandler).toEqual({
      connectionTimeout: SES_CONNECT_TIMEOUT_MS,
      requestTimeout: SES_REQUEST_TIMEOUT_MS,
    })
    const attempts = config.maxAttempts * (SES_CONNECT_TIMEOUT_MS + SES_REQUEST_TIMEOUT_MS)
    expect(attempts).toBeLessThanOrEqual(SES_CALL_TIMEOUT_MS)
    expect(SES_CALL_TIMEOUT_MS * 5).toBeLessThan(STALE_CLAIM_MS)
  })
})

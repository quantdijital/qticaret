import type { KeyObject } from "node:crypto"
import {
  privateKeyFromSeed,
  publicKeyFromRaw,
  rawPublicKey,
  signDocument,
  signerFromPrivateKey,
} from "@qticaret/server-kit"
import { RESEND_REPORT_PURPOSE } from "@qticaret/types/control-plane"
import type { ResendReportDocument } from "@qticaret/types/control-plane"
import { TENANT_ID, TEST_ONLY_CP_SEED } from "@qticaret/types/control-plane/testing"
import { checkResendReport } from "../resend-report"

const cp = signerFromPrivateKey(privateKeyFromSeed(TEST_ONLY_CP_SEED))
// A key the shop does not trust
const stranger = signerFromPrivateKey(privateKeyFromSeed(Buffer.alloc(32, 7)))
const publicKeys: ReadonlyMap<string, KeyObject> = new Map([
  [cp.kid, publicKeyFromRaw(rawPublicKey(cp.privateKey))],
])
const NOW = 1_796_000_000

const document = (overrides: Partial<ResendReportDocument> = {}): ResendReportDocument => ({
  version: 1,
  tenant_id: TENANT_ID,
  event_id: "msg_2Kp3abcDEF",
  event_type: "email.bounced",
  reason: "bounce",
  detail: "General",
  recipients: ["geri-donen@example.com"],
  issued_at: NOW,
  ...overrides,
})

const signed = (doc: unknown, signer = cp, purpose = RESEND_REPORT_PURPOSE) => ({
  document: doc,
  ...signDocument(purpose, doc, signer),
})

const check = (raw: unknown, overrides: Partial<{ tenantId: string | null; now: number }> = {}) =>
  checkResendReport(raw, {
    publicKeys,
    tenantId: overrides.tenantId === undefined ? TENANT_ID : overrides.tenantId,
    now: overrides.now ?? NOW,
  })

describe("checkResendReport (adr/0036 Ek 2026-12-11)", () => {
  it("takes the control plane's report for this shop, fresh", () => {
    const doc = document()
    expect(check(signed(doc))).toEqual({ ok: true, document: doc })
    // Four minutes either side of the clock is still fresh
    expect(check(signed(doc), { now: NOW + 4 * 60 }).ok).toBe(true)
    expect(check(signed(doc), { now: NOW - 4 * 60 }).ok).toBe(true)
  })

  it("refuses another key, another purpose, a changed document and a bad shape", () => {
    const doc = document()
    expect(check(signed(doc, stranger))).toEqual({ ok: false, code: "signature.unknown_key" })
    expect(check(signed(doc, cp, "plan"))).toEqual({ ok: false, code: "signature.invalid" })
    const tampered = { ...signed(doc), document: { ...doc, recipients: ["baska@example.com"] } }
    expect(check(tampered)).toEqual({ ok: false, code: "signature.invalid" })
    expect(check(signed({ ...doc, extra: 1 }))).toEqual({
      ok: false,
      code: "control_plane.document_invalid",
    })
    expect(check(signed(document({ recipients: [] })))).toEqual({
      ok: false,
      code: "control_plane.document_invalid",
    })
    expect(check(null)).toEqual({ ok: false, code: "control_plane.document_invalid" })
  })

  it("refuses another shop's report, or any with no shop id configured", () => {
    const other = signed(document({ tenant_id: "ten_01JCP0OTHER000000000000000" }))
    expect(check(other)).toEqual({ ok: false, code: "control_plane.wrong_tenant" })
    expect(check(signed(document()), { tenantId: null })).toEqual({
      ok: false,
      code: "control_plane.wrong_tenant",
    })
  })

  it("refuses a report signed more than five minutes away (a replay later on)", () => {
    expect(check(signed(document()), { now: NOW + 6 * 60 })).toEqual({
      ok: false,
      code: "control_plane.document_stale",
    })
    expect(check(signed(document()), { now: NOW - 6 * 60 })).toEqual({
      ok: false,
      code: "control_plane.document_stale",
    })
  })
})

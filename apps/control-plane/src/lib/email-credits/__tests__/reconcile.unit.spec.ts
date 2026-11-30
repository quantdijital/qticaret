import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { AI_CREDITS_MODULE } from "../../../modules/ai-credits"
import type {
  EmailFailedCharge,
  EmailUnbilled,
  EmailWalletMismatch,
} from "../../../modules/ai-credits/service-email-checks"
import type { EmailCharge } from "../../../modules/ai-credits/service-email"
import { CP_AUDIT_MODULE } from "../../../modules/cp-audit"
import type { CpAuditInput } from "../../../modules/cp-audit/service"
import { EMAIL_RECONCILE_DAYS, EMAIL_RECONCILE_STALE_MS, reconcileEmailCredits } from "../reconcile"

const NOW = new Date("2026-12-01T00:40:00Z")

/** A charge the fake module holds: failed (listed) or unsure (counted). */
type Finding = EmailFailedCharge & { state: "failed" | "missing" | "in_flight" }

/** A container whose ai-credits module answers the given rows; refunds and audits are kept. */
function world(input: {
  findings?: Finding[]
  unbilled?: EmailUnbilled[]
  mismatches?: EmailWalletMismatch[]
  refundFails?: string[]
}) {
  const findings = [...(input.findings ?? [])]
  const refunds: string[] = []
  const audits: CpAuditInput[] = []
  const logs: string[] = []
  const windows: { from: Date; staleBefore: Date }[] = []
  const log = (line: string) => logs.push(line)
  const credits = {
    // The module reads the failed claims (listed) and the unsure ones (counted) apart
    emailFailedCharges: (_from: Date, take: number, after: string | null) => {
      const rest = findings.filter(
        (row) => row.state === "failed" && (after === null || row.id > after)
      )
      return Promise.resolve(
        rest
          .slice(0, take)
          .map(({ id, tenant_id, message_key }) => ({ id, tenant_id, message_key }))
      )
    },
    emailUnsettledCounts: (window: { from: Date; staleBefore: Date }) => {
      windows.push(window)
      const counts = new Map<string, number>()
      for (const row of findings.filter((one) => one.state !== "failed")) {
        counts.set(row.tenant_id, (counts.get(row.tenant_id) ?? 0) + 1)
      }
      return Promise.resolve([...counts].map(([tenant_id, count]) => ({ tenant_id, count })))
    },
    refundFailedEmail: (tenantId: string, key: string) => {
      if (input.refundFails?.includes(key)) {
        return Promise.reject(new Error("db down: ayse@example.com"))
      }
      if (refunds.includes(`${tenantId}/${key}`)) {
        return Promise.resolve({ released: false, credited: false })
      }
      refunds.push(`${tenantId}/${key}`)
      return Promise.resolve({ released: true, credited: true })
    },
    emailUnbilled: (_from: Date, take: number, after: string | null) => {
      const rest = (input.unbilled ?? []).filter((row) => after === null || row.id > after)
      return Promise.resolve(rest.slice(0, take))
    },
    emailWalletMismatches: () => Promise.resolve(input.mismatches ?? []),
  }
  const container = {
    resolve: (key: string): unknown => {
      if (key === AI_CREDITS_MODULE) {
        return credits
      }
      if (key === CP_AUDIT_MODULE) {
        return {
          record: (entry: CpAuditInput) => {
            audits.push(entry)
            return Promise.resolve(entry)
          },
        }
      }
      if (key === ContainerRegistrationKeys.LOGGER) {
        return { info: log, warn: log, error: log }
      }
      throw new Error(`unknown ${key}`)
    },
  }
  return { container: container as never, refunds, audits, logs, windows }
}

const finding = (id: string, tenant: string, state: Finding["state"]) => ({
  id,
  tenant_id: tenant,
  message_key: `campaign:cmp_1:${id}`,
  state,
})

describe("the e-mail credits' daily reconcile (docs/27 M2)", () => {
  it("gives back only a charge whose send SES refused for certain", async () => {
    const w = world({
      findings: [
        finding("emchg_1", "ten_a", "failed"),
        finding("emchg_2", "ten_a", "missing"),
        finding("emchg_3", "ten_b", "in_flight"),
      ],
    })
    const run = await reconcileEmailCredits(w.container, NOW, {
      charge: () => Promise.reject(new Error("not here")),
    })
    expect(w.refunds).toEqual(["ten_a/campaign:cmp_1:emchg_1"])
    expect(run).toEqual({
      refunded: 1,
      uncertain: 2,
      charged: 0,
      unpaid: 0,
      mismatched_shops: 0,
      failed: 0,
    })
    expect(w.audits).toEqual([
      expect.objectContaining({
        kind: "system",
        action: "email_credit.reconcile",
        resource_type: "tenant",
        resource_id: "ten_a",
        changes: { refunded: 1, charged: 0, refunded_charges: ["emchg_1"], charged_messages: [] },
      }),
    ])
  })

  it("reads the relay's keeping window and leaves a claim in its first hour alone", async () => {
    const w = world({})
    await reconcileEmailCredits(w.container, NOW)
    expect(w.windows[0]).toEqual({
      from: new Date(NOW.getTime() - EMAIL_RECONCILE_DAYS * 24 * 60 * 60 * 1000),
      staleBefore: new Date(NOW.getTime() - EMAIL_RECONCILE_STALE_MS),
    })
  })

  it("charges a message SES took with no credit taken, once; none left is counted", async () => {
    const charged: string[] = []
    const w = world({
      unbilled: [
        { id: "emmsg_1", tenant_id: "ten_a", idempotency_key: "k1" },
        { id: "emmsg_2", tenant_id: "ten_a", idempotency_key: "k2" },
        { id: "emmsg_3", tenant_id: "ten_b", idempotency_key: "k3" },
      ],
    })
    const charge = (tenantId: string, key: string): Promise<EmailCharge> => {
      charged.push(key)
      return Promise.resolve(
        tenantId === "ten_b" ? { kind: "exhausted" } : { kind: "charged", bucket: "plan" }
      )
    }
    const run = await reconcileEmailCredits(w.container, NOW, { charge })
    expect(charged).toEqual(["k1", "k2", "k3"])
    expect(run).toMatchObject({ charged: 2, unpaid: 1 })
    expect(w.audits).toHaveLength(1)
    expect(w.audits[0]?.changes).toMatchObject({
      charged: 2,
      charged_messages: ["emmsg_1", "emmsg_2"],
    })
  })

  it("reads page after page and goes on past a row whose change failed", async () => {
    const w = world({
      findings: [
        finding("emchg_1", "ten_a", "failed"),
        finding("emchg_2", "ten_a", "failed"),
        finding("emchg_3", "ten_a", "failed"),
      ],
      refundFails: ["campaign:cmp_1:emchg_2"],
    })
    const run = await reconcileEmailCredits(w.container, NOW, { batch: 2 })
    expect(run).toMatchObject({ refunded: 2, failed: 1 })
    expect(w.logs.join("\n")).not.toContain("ayse@example.com")
  })

  it("changes nothing on a second run (the module's statements are conditional)", async () => {
    const w = world({ findings: [finding("emchg_1", "ten_a", "failed")] })
    await reconcileEmailCredits(w.container, NOW)
    const again = await reconcileEmailCredits(w.container, NOW)
    expect(again.refunded).toBe(0)
    expect(w.audits).toHaveLength(1)
  })

  it("logs numbers and shops only: never a message key", async () => {
    const w = world({
      findings: [finding("emchg_1", "ten_a", "missing")],
      mismatches: [
        {
          tenant_id: "ten_c",
          wallet: { plan: 3, purchased: 0 },
          expected: { plan: 4, purchased: 0 },
        },
      ],
    })
    const run = await reconcileEmailCredits(w.container, NOW)
    expect(run.mismatched_shops).toBe(1)
    const logged = w.logs.join("\n")
    expect(logged).toContain('cp.email_credit_unsettled {"tenant_id":"ten_a","count":1}')
    expect(logged).toContain("cp.email_credit_mismatch")
    expect(logged).not.toContain("campaign:cmp_1")
  })
})

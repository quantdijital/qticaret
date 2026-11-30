import { EmailCredits } from "../service-email"
import type { EmailWalletRow } from "../service-email"
import { STALE } from "../sql"

const TENANT = "ten_01shop"
const NOW = new Date("2026-11-30T10:00:00Z")

/** A connection that answers the wallet's row and the month's count, and keeps every statement. */
function fakeManager(wallet: EmailWalletRow | null, used = 0) {
  const statements: string[] = []
  const manager = {
    execute: (sql: string): Promise<unknown> => {
      statements.push(sql)
      if (sql.includes("FROM email_credit_wallet")) {
        return Promise.resolve(wallet ? [wallet] : [])
      }
      return Promise.resolve([{ count: String(used) }])
    },
  }
  return { manager, statements }
}

const read = (manager: unknown, grant: number | null) =>
  EmailCredits.prototype.emailWallet.call({} as EmailCredits, TENANT, { now: NOW, grant }, {
    manager,
  } as never)

describe("the e-mail wallet's read (security review B3)", () => {
  it("reads without a lock or a write", async () => {
    const { manager, statements } = fakeManager(
      { plan_balance: 40, plan_period: "2026-11", plan_allowance: 100, purchased_balance: 5 },
      60
    )
    expect(await read(manager, null)).toEqual({
      plan_balance: 40,
      plan_period: "2026-11",
      plan_allowance: 100,
      purchased_balance: 5,
      used_this_month: 60,
    })
    for (const sql of statements) {
      expect(sql).not.toMatch(/FOR UPDATE|INSERT|UPDATE |DELETE/)
    }
  })

  it("asks for the allowance when the month is behind, then shows it rolled, writing nothing", async () => {
    const { manager, statements } = fakeManager({
      plan_balance: 7,
      plan_period: "2026-10",
      plan_allowance: 100,
      purchased_balance: 5,
    })
    expect(await read(manager, null)).toBe(STALE)
    expect(await read(manager, 200)).toEqual({
      plan_balance: 200,
      plan_period: "2026-11",
      plan_allowance: 200,
      purchased_balance: 5,
      used_this_month: 0,
    })
    for (const sql of statements) {
      expect(sql).not.toMatch(/FOR UPDATE|INSERT|UPDATE |DELETE/)
    }
  })

  it("shows a shop with no wallet yet its allowance and nothing bought", async () => {
    const { manager } = fakeManager(null)
    expect(await read(manager, 50)).toMatchObject({
      plan_balance: 50,
      plan_allowance: 50,
      purchased_balance: 0,
    })
  })
})

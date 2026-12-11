import StaffAppSessionModuleService from "../service"

/**
 * The one-step sign-in's handoffs (adr/0094 Ek 2026-12-11b) over a fake
 * table that applies the service's statements as PostgreSQL would. The
 * statements themselves run against a database in service.spec.ts.
 */

const MINUTE = 60 * 1000
const DAY = 24 * 60 * MINUTE

interface Row {
  id: string
  handoff_hash: string
  user_id: string
  auth_identity_id: string
  mfa_challenge: unknown
  expires_at: Date
  used_at: Date | null
  created_at: Date
}

let rows: Row[] = []

function execute(sql: string, params: unknown[]): Promise<unknown[]> {
  if (sql.includes("UPDATE staff_app_handoff")) {
    const [now, , hash, notAfter] = params as [Date, Date, string, Date]
    const row = rows.find(
      (r) => r.handoff_hash === hash && r.used_at === null && r.expires_at > notAfter
    )
    if (!row) {
      return Promise.resolve([])
    }
    row.used_at = now
    return Promise.resolve([{ ...row }])
  }
  if (sql.includes("DELETE FROM staff_app_handoff")) {
    const [before] = params as [Date]
    const gone = rows.filter((r) => r.expires_at < before)
    rows = rows.filter((r) => !gone.includes(r))
    return Promise.resolve(gone.map((r) => ({ id: r.id })))
  }
  throw new Error(`unexpected statement: ${sql}`)
}

const context = { transactionManager: { execute } } as never
const created: unknown[] = []
const service = {
  createStaffAppHandoffs: (data: Omit<Row, "created_at">) => {
    created.push(data)
    rows.push({ ...data, created_at: T0 })
    return Promise.resolve(data)
  },
} as unknown as StaffAppSessionModuleService

const T0 = new Date("2026-12-11T10:00:00.000Z")
const at = (ms: number) => new Date(T0.getTime() + ms)

const issue = (fields: { id: string; hash: string; expires_at?: Date; now?: Date }) =>
  StaffAppSessionModuleService.prototype.issueHandoff.call(
    service,
    {
      id: fields.id,
      handoff_hash: fields.hash,
      user_id: "user_1",
      auth_identity_id: "authid_1",
      mfa_challenge: fields.id === "apphof_mfa" ? { id: "mfach_1", methods: ["totp"] } : null,
      expires_at: fields.expires_at ?? at(MINUTE),
      now: fields.now ?? T0,
    },
    context
  )

const take = (hash: string, now: Date) =>
  StaffAppSessionModuleService.prototype.takeHandoff.call(service, { hash, now }, context)

beforeEach(() => {
  rows = []
  created.length = 0
})

describe("takeHandoff: once, within its minute", () => {
  it("answers the row the first time and null after", async () => {
    await issue({ id: "apphof_1", hash: "hash-1" })

    await expect(take("hash-1", at(10_000))).resolves.toEqual({
      id: "apphof_1",
      user_id: "user_1",
      auth_identity_id: "authid_1",
      mfa_challenge: null,
      created_at: T0,
    })
    await expect(take("hash-1", at(11_000))).resolves.toBeNull()
  })

  it("of two redemptions at once, gives the row to one only", async () => {
    await issue({ id: "apphof_1", hash: "hash-1" })

    const both = await Promise.all([take("hash-1", at(1000)), take("hash-1", at(1000))])

    expect(both.filter((taken) => taken !== null)).toHaveLength(1)
  })

  it("answers null once it expired, and for a hash it does not hold", async () => {
    await issue({ id: "apphof_1", hash: "hash-1" })

    await expect(take("hash-1", at(MINUTE))).resolves.toBeNull()
    await expect(take("hash-other", at(1000))).resolves.toBeNull()
  })

  it("carries the 2FA challenge the password opened, as stored", async () => {
    await issue({ id: "apphof_mfa", hash: "hash-mfa" })

    await expect(take("hash-mfa", at(1000))).resolves.toMatchObject({
      mfa_challenge: { id: "mfach_1", methods: ["totp"] },
    })
  })
})

describe("issueHandoff", () => {
  it("stores the hash, never anything else of the handoff, unused", async () => {
    await issue({ id: "apphof_1", hash: "hash-1" })

    expect(created).toEqual([
      expect.objectContaining({ id: "apphof_1", handoff_hash: "hash-1", used_at: null }),
    ])
  })

  it("purges handoffs that expired more than a day ago", async () => {
    await issue({ id: "apphof_old", hash: "hash-old", expires_at: at(-DAY - MINUTE) })
    await issue({ id: "apphof_recent", hash: "hash-recent", expires_at: at(-MINUTE) })

    await issue({ id: "apphof_new", hash: "hash-new" })

    expect(rows.map((row) => row.id)).toEqual(["apphof_recent", "apphof_new"])
  })
})

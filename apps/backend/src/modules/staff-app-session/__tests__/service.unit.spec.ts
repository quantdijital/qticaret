import StaffAppSessionModuleService from "../service"

/**
 * The session service's decisions (adr/0094 Ek 2026-12-11 §2) over a fake
 * table that applies its statements as PostgreSQL would for one row. The
 * statements themselves run against a database in the module test
 * (service.spec.ts).
 */

const DAY = 24 * 60 * 60 * 1000
const LIFETIME = 30 * DAY

interface Row {
  id: string
  user_id: string
  auth_identity_id: string
  refresh_hash: string
  previous_hash: string | null
  mfa_enabled: boolean
  mfa_completed_at: Date | null
  opened_at: Date
  last_used_at: Date
  expires_at: Date
  revoked_at: Date | null
  revoked_reason: string | null
}

let rows: Row[] = []

const facts = (row: Row) => ({
  id: row.id,
  user_id: row.user_id,
  auth_identity_id: row.auth_identity_id,
  mfa_enabled: row.mfa_enabled,
  mfa_completed_at: row.mfa_completed_at,
  opened_at: row.opened_at,
})

/** The service's three conditional statements, applied to `rows`. */
function execute(sql: string, params: unknown[]): Promise<unknown[]> {
  if (sql.includes("SET previous_hash = refresh_hash")) {
    const [next, now, expires, , id, presented] = params as [
      string,
      Date,
      Date,
      Date,
      string,
      string,
    ]
    const row = rows.find(
      (r) =>
        r.id === id && r.refresh_hash === presented && r.revoked_at === null && r.expires_at > now
    )
    if (!row) {
      return Promise.resolve([])
    }
    Object.assign(row, {
      previous_hash: row.refresh_hash,
      refresh_hash: next,
      last_used_at: now,
      expires_at: expires,
    })
    return Promise.resolve([facts(row)])
  }
  if (sql.includes("revoked_reason = 'reuse'")) {
    const [now, , id, presented] = params as [Date, Date, string, string]
    const row = rows.find((r) => r.id === id && r.previous_hash === presented && !r.revoked_at)
    if (!row) {
      return Promise.resolve([])
    }
    Object.assign(row, { revoked_at: now, revoked_reason: "reuse" })
    return Promise.resolve([{ user_id: row.user_id }])
  }
  if (sql.includes("SET revoked_at = ?, revoked_reason = ?")) {
    const [now, reason, , userId, ...narrow] = params as [Date, string, Date, string, ...string[]]
    const rest = [...narrow]
    const only = sql.includes("AND id = ?") ? rest.shift() : undefined
    const except = sql.includes("AND id <> ?") ? rest.shift() : undefined
    const ended = rows.filter(
      (r) =>
        r.user_id === userId &&
        r.revoked_at === null &&
        (only === undefined || r.id === only) &&
        (except === undefined || r.id !== except)
    )
    for (const row of ended) {
      Object.assign(row, { revoked_at: now, revoked_reason: reason })
    }
    return Promise.resolve(ended.map((row) => ({ id: row.id })))
  }
  if (sql.includes("SET opened_at = ?")) {
    const [when, , id, userId, now] = params as [Date, Date, string, string, Date]
    const row = rows.find(
      (r) => r.id === id && r.user_id === userId && r.revoked_at === null && r.expires_at > now
    )
    if (!row) {
      return Promise.resolve([])
    }
    row.opened_at = when
    return Promise.resolve([{ id: row.id }])
  }
  throw new Error(`unexpected statement: ${sql}`)
}

const context = { transactionManager: { execute } } as never
const service = {} as StaffAppSessionModuleService

const T0 = new Date("2026-12-11T10:00:00.000Z")
const at = (ms: number) => new Date(T0.getTime() + ms)

function open(fields: Partial<Row> = {}): Row {
  const row: Row = {
    id: "appses_1",
    user_id: "user_1",
    auth_identity_id: "authid_1",
    refresh_hash: "hash-a",
    previous_hash: null,
    mfa_enabled: true,
    mfa_completed_at: T0,
    opened_at: T0,
    last_used_at: T0,
    expires_at: at(LIFETIME),
    revoked_at: null,
    revoked_reason: null,
    ...fields,
  }
  rows.push(row)
  return row
}

const rotate = (presented: string, next: string, now: Date, id = "appses_1") =>
  StaffAppSessionModuleService.prototype.rotate.call(
    service,
    { id, presented, next, now, lifetimeMs: LIFETIME },
    context
  )

const end = (input: Parameters<StaffAppSessionModuleService["endSessions"]>[0]) =>
  StaffAppSessionModuleService.prototype.endSessions.call(service, input, context)

beforeEach(() => {
  rows = []
})

describe("rotate: the refresh chain", () => {
  it("swaps the current hash for the new one and keeps the old as the previous", async () => {
    const row = open()

    const outcome = await rotate("hash-a", "hash-b", at(DAY))

    expect(outcome).toEqual({
      outcome: "rotated",
      session: {
        id: "appses_1",
        user_id: "user_1",
        auth_identity_id: "authid_1",
        mfa_enabled: true,
        mfa_completed_at: T0,
        opened_at: T0,
      },
    })
    expect(row).toMatchObject({ refresh_hash: "hash-b", previous_hash: "hash-a" })
  })

  it("slides the session thirty days from each refresh", async () => {
    const row = open()

    await rotate("hash-a", "hash-b", at(20 * DAY))
    expect(row.expires_at).toEqual(at(50 * DAY))
    expect(row.last_used_at).toEqual(at(20 * DAY))

    // Past the first thirty days, alive because it was used
    await rotate("hash-b", "hash-c", at(45 * DAY))
    expect(row.expires_at).toEqual(at(75 * DAY))
  })

  it("refuses a session thirty days unused, without ending it as a reuse", async () => {
    const row = open()

    await expect(rotate("hash-a", "hash-b", at(LIFETIME + 1))).resolves.toEqual({
      outcome: "invalid",
    })
    expect(row).toMatchObject({ refresh_hash: "hash-a", revoked_reason: null })
  })

  it("refuses an ended session's current token", async () => {
    open({ revoked_at: T0, revoked_reason: "logout" })

    await expect(rotate("hash-a", "hash-b", at(DAY))).resolves.toEqual({ outcome: "invalid" })
  })

  it("ends the whole session when the previous token comes back (reuse)", async () => {
    const row = open()
    await rotate("hash-a", "hash-b", at(DAY))

    const outcome = await rotate("hash-a", "hash-x", at(DAY + 1000))

    expect(outcome).toEqual({ outcome: "reused", user_id: "user_1" })
    expect(row).toMatchObject({ revoked_reason: "reuse", revoked_at: at(DAY + 1000) })
    // The family is dead: the current token no longer refreshes either
    await expect(rotate("hash-b", "hash-c", at(DAY + 2000))).resolves.toEqual({
      outcome: "invalid",
    })
  })

  it("lets only one of two refreshes with the same token win; the second ends the family", async () => {
    const row = open()

    const first = await rotate("hash-a", "hash-b", at(DAY))
    const second = await rotate("hash-a", "hash-c", at(DAY))

    expect(first.outcome).toBe("rotated")
    expect(second.outcome).toBe("reused")
    expect(row.revoked_reason).toBe("reuse")
  })

  it("only refuses an unknown token: knowing the session id ends nobody's session", async () => {
    const row = open()

    await expect(rotate("hash-guess", "hash-b", at(DAY))).resolves.toEqual({ outcome: "invalid" })
    expect(row).toMatchObject({ refresh_hash: "hash-a", revoked_at: null })
  })

  it("does not rotate another session with this one's token", async () => {
    open()
    open({ id: "appses_2", refresh_hash: "hash-z" })

    await expect(rotate("hash-a", "hash-b", at(DAY), "appses_2")).resolves.toEqual({
      outcome: "invalid",
    })
  })
})

describe("endSessions", () => {
  beforeEach(() => {
    open({ id: "appses_1" })
    open({ id: "appses_2", refresh_hash: "hash-2" })
    open({ id: "appses_3", refresh_hash: "hash-3", user_id: "user_2" })
  })

  it("ends all the member's open sessions, nobody else's", async () => {
    await expect(end({ user_id: "user_1", reason: "staff_removed", now: T0 })).resolves.toEqual([
      "appses_1",
      "appses_2",
    ])
    expect(rows.map((row) => row.revoked_reason)).toEqual(["staff_removed", "staff_removed", null])
  })

  it("keeps the one asking (except)", async () => {
    await expect(
      end({ user_id: "user_1", reason: "end_others", except: "appses_1" })
    ).resolves.toEqual(["appses_2"])
    expect(rows[0]?.revoked_at).toBeNull()
  })

  it("ends one (only), and only the member's own", async () => {
    await expect(end({ user_id: "user_1", reason: "logout", only: "appses_2" })).resolves.toEqual([
      "appses_2",
    ])
    await expect(end({ user_id: "user_1", reason: "logout", only: "appses_3" })).resolves.toEqual(
      []
    )
    expect(rows[2]?.revoked_at).toBeNull()
  })

  it("does not end an ended session again (its reason stays)", async () => {
    await end({ user_id: "user_1", reason: "logout", only: "appses_1" })

    await expect(end({ user_id: "user_1", reason: "password_change" })).resolves.toEqual([
      "appses_2",
    ])
    expect(rows[0]?.revoked_reason).toBe("logout")
  })
})

describe("reopen: a password changed from the session keeps it (PR #735 review O2)", () => {
  const reopen = (input: Parameters<StaffAppSessionModuleService["reopen"]>[0]) =>
    StaffAppSessionModuleService.prototype.reopen.call(service, input, context)

  it("moves the member's own open session's opened_at", async () => {
    const row = open()

    await expect(reopen({ id: "appses_1", user_id: "user_1", at: at(DAY) })).resolves.toBe(true)
    expect(row.opened_at).toEqual(at(DAY))
  })

  it.each([
    ["another member's session", {}, "user_2"],
    ["an ended session", { revoked_at: T0, revoked_reason: "logout" }, "user_1"],
    ["an expired session", { expires_at: at(DAY / 2) }, "user_1"],
  ])("moves nothing for %s", async (_label, fields, userId) => {
    const row = open(fields)

    await expect(reopen({ id: "appses_1", user_id: userId, at: at(DAY) })).resolves.toBe(false)
    expect(row.opened_at).toEqual(T0)
  })
})

describe("openSession: checked on every app request", () => {
  const read = (row: Partial<Row> | undefined, now = at(DAY)) =>
    StaffAppSessionModuleService.prototype.openSession.call(
      {
        // What MedusaService gives the decorator; the context's manager is used
        baseRepository_: { getFreshManager: () => ({}) },
        listStaffAppSessions: () => Promise.resolve(row ? [row] : []),
      } as unknown as StaffAppSessionModuleService,
      "appses_1",
      now,
      { manager: {} } as never
    )

  it("gives an open session's facts", async () => {
    await expect(read(open())).resolves.toMatchObject({ id: "appses_1", user_id: "user_1" })
  })

  it.each([
    ["missing", undefined],
    ["ended", { revoked_at: T0 }],
    ["expired", { expires_at: at(DAY) }],
  ])("gives nothing for a session %s", async (_label, fields) => {
    await expect(read(fields === undefined ? undefined : open(fields))).resolves.toBeNull()
  })
})

import type Redis from "ioredis"
import {
  TURN_CLAIM_TTL_MS,
  claimTurn,
  createMemoryTurnClaimStore,
  createRedisTurnClaimStore,
  finishTurn,
  readTurn,
  releaseTurn,
} from "../turn-claim"

const TURN = "6f1c2a5e-8d4b-4c3a-9e2f-1a2b3c4d5e6f"
const CONVERSATION = "aichat_01JZ8K3M4N5P6Q7R8S9T0V1W2X"

describe("a chat turn's claim (adr/0093 Ek 2026-12-03)", () => {
  it("is the first request's; a repeat while it runs is told so", async () => {
    const store = createMemoryTurnClaimStore()
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "claimed" })
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "running" })
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "running" })
  })

  it("points a repeat after the answer at its conversation", async () => {
    const store = createMemoryTurnClaimStore()
    await claimTurn(store, "user_1", TURN)
    await finishTurn(store, "user_1", TURN, CONVERSATION)
    expect(await claimTurn(store, "user_1", TURN)).toEqual({
      state: "done",
      conversation_id: CONVERSATION,
    })
  })

  it("lets a failed turn be sent again", async () => {
    const store = createMemoryTurnClaimStore()
    await claimTurn(store, "user_1", TURN)
    await releaseTurn(store, "user_1", TURN)
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "claimed" })
  })

  it("keeps people apart: the same id from another person is theirs", async () => {
    const store = createMemoryTurnClaimStore()
    await claimTurn(store, "user_1", TURN)
    await finishTurn(store, "user_1", TURN, CONVERSATION)
    expect(await claimTurn(store, "user_2", TURN)).toEqual({ state: "claimed" })
    expect(await claimTurn(store, "user_1", TURN)).toMatchObject({ state: "done" })
  })

  it("lapses after ten minutes", async () => {
    let now = 1_000
    const store = createMemoryTurnClaimStore(() => now)
    await claimTurn(store, "user_1", TURN)
    now += TURN_CLAIM_TTL_MS - 1
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "running" })
    now += 1
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "claimed" })
  })

  it("claims with SET NX and a lifetime in Redis, under the person's key, and keeps no words", async () => {
    const values = new Map<string, string>()
    const calls: unknown[][] = []
    const redis = {
      set: jest.fn((key: string, value: string, ...rest: unknown[]) => {
        calls.push([key, value, ...rest])
        if (rest.includes("NX") && values.has(key)) {
          return Promise.resolve(null)
        }
        values.set(key, value)
        return Promise.resolve("OK")
      }),
      get: jest.fn((key: string) => Promise.resolve(values.get(key) ?? null)),
      del: jest.fn((key: string) => Promise.resolve(values.delete(key) ? 1 : 0)),
    } as unknown as Redis
    const store = createRedisTurnClaimStore(redis, "qt:aichatturn:shop:")
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "claimed" })
    expect(calls[0]).toEqual([
      `qt:aichatturn:shop:user_1:${TURN}`,
      "running",
      "PX",
      TURN_CLAIM_TTL_MS,
      "NX",
    ])
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "running" })
    await finishTurn(store, "user_1", TURN, CONVERSATION)
    expect(values.get(`qt:aichatturn:shop:user_1:${TURN}`)).toBe(`done:${CONVERSATION}`)
    expect(await claimTurn(store, "user_1", TURN)).toMatchObject({ state: "done" })
    await releaseTurn(store, "user_1", TURN)
    expect(values.size).toBe(0)
  })
})

describe("a chat turn read while the page waits (GET …/turns/:turn_id)", () => {
  it("answers running, then the conversation, without claiming it", async () => {
    const store = createMemoryTurnClaimStore()
    expect(await readTurn(store, "user_1", TURN)).toEqual({ status: "unknown" })
    // Reading claims nothing: the turn is still the first sender's to run
    expect(await claimTurn(store, "user_1", TURN)).toEqual({ state: "claimed" })
    expect(await readTurn(store, "user_1", TURN)).toEqual({ status: "running" })
    await finishTurn(store, "user_1", TURN, CONVERSATION)
    expect(await readTurn(store, "user_1", TURN)).toEqual({
      status: "done",
      conversation_id: CONVERSATION,
    })
  })

  it("is unknown for another person's turn, a failed one and a lapsed one", async () => {
    let now = 1_000
    const store = createMemoryTurnClaimStore(() => now)
    await claimTurn(store, "user_1", TURN)
    await finishTurn(store, "user_1", TURN, CONVERSATION)
    expect(await readTurn(store, "user_2", TURN)).toEqual({ status: "unknown" })
    now += TURN_CLAIM_TTL_MS
    expect(await readTurn(store, "user_1", TURN)).toEqual({ status: "unknown" })
    await claimTurn(store, "user_1", TURN)
    await releaseTurn(store, "user_1", TURN)
    expect(await readTurn(store, "user_1", TURN)).toEqual({ status: "unknown" })
  })

  it("reads the person's key with GET in Redis and sets nothing", async () => {
    const set = jest.fn()
    const get = jest.fn(() => Promise.resolve(`done:${CONVERSATION}`))
    const redis = { set, get, del: jest.fn() } as unknown as Redis
    const store = createRedisTurnClaimStore(redis, "qt:aichatturn:shop:")
    expect(await readTurn(store, "user_1", TURN)).toEqual({
      status: "done",
      conversation_id: CONVERSATION,
    })
    expect(get).toHaveBeenCalledWith(`qt:aichatturn:shop:user_1:${TURN}`)
    expect(set).not.toHaveBeenCalled()
  })
})

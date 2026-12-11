import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { solveChallenge } from "@qticaret/server-kit"
import type { Challenge } from "@qticaret/server-kit"
import { APP_ENTRY_PROOF_BITS, requireAppEntryProof } from "../app-entry-proof"

/**
 * The app entry gate's proof of work (adr/0094 Ek 2026-12-11b, security
 * review H1): no shop is asked before the client has done the work, the
 * proof stands for its own client only, and once.
 */

const used = new Map<string, number>()
jest.mock("../rate-limit", () => ({
  clientBucket: (req: { ip?: string }) => req.ip ?? "unknown",
  sharedRateLimitStore: () => ({
    hit: (key: string) => {
      const count = (used.get(key) ?? 0) + 1
      used.set(key, count)
      return Promise.resolve({ count, resetAt: 0 })
    },
  }),
}))

const KEY = Buffer.alloc(32, 7)
const gate = requireAppEntryProof({ hashKey: () => KEY })

function request(ip: string, proof?: string): MedusaRequest {
  return {
    method: "POST",
    url: "/public/app-entry/sign-in",
    originalUrl: "/public/app-entry/sign-in",
    ip,
    headers: proof === undefined ? {} : { "x-challenge": proof },
    scope: { resolve: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }) },
  } as unknown as MedusaRequest
}

async function run(req: MedusaRequest) {
  const state: {
    status?: number | undefined
    body?: { message?: string; challenge?: Challenge } | undefined
  } = {}
  const res = {
    headersSent: false,
    setHeader: jest.fn(),
    removeHeader: jest.fn(),
    status(code: number) {
      state.status = code
      return res
    },
    json(body: typeof state.body) {
      state.body = body
      return res
    },
  }
  const next = jest.fn()
  await gate(req, res as unknown as MedusaResponse, next)
  return { ...state, next }
}

const asked = (challenge: Challenge | undefined): Challenge => {
  if (!challenge) {
    throw new Error("no challenge asked")
  }
  return challenge
}

const solved = (challenge: Challenge) =>
  `${challenge.token}.${solveChallenge(challenge.salt, challenge.bits)}`

beforeEach(() => {
  used.clear()
})

describe("the app entry gate's proof of work", () => {
  it("asks a proof as hard as the shop's app path before anything else", async () => {
    const out = await run(request("203.0.113.5"))

    expect(out.status).toBe(428)
    expect(out.body?.message).toBe("fraud.challenge_required")
    expect(out.body?.challenge?.bits).toBe(APP_ENTRY_PROOF_BITS)
    expect(APP_ENTRY_PROOF_BITS).toBe(21)
    expect(out.next).not.toHaveBeenCalled()
  })

  it("lets a solved proof through once, for its own client only", async () => {
    const challenge = asked((await run(request("203.0.113.5"))).body?.challenge)
    const proof = solved(challenge)

    const elsewhere = await run(request("198.51.100.9", proof))
    const first = await run(request("203.0.113.5", proof))
    const again = await run(request("203.0.113.5", proof))

    expect(elsewhere.status).toBe(428)
    expect(first.next).toHaveBeenCalledTimes(1)
    expect(first.status).toBeUndefined()
    expect(again.status).toBe(428)
    expect(again.next).not.toHaveBeenCalled()
  })

  it("refuses an unsolved or forged proof", async () => {
    const challenge = asked((await run(request("203.0.113.5"))).body?.challenge)
    const [scope = "", salt = "", bits = "", until = ""] = challenge.token.split(".")

    const unsolved = await run(request("203.0.113.5", `${challenge.token}.0`))
    const forged = await run(request("203.0.113.5", `${scope}.${salt}.${bits}.${until}.x.1`))

    expect([unsolved.status, forged.status]).toEqual([428, 428])
  })
})

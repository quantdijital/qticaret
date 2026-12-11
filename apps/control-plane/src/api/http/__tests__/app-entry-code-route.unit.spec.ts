import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { requestEntryCode } from "../../../lib/app-entry/codes"
import { holdUntil } from "../../../lib/tenants/shop-entry"
import { POST } from "../../public/app-entry/code/route"
import { auditEntry } from "../app-entry"

jest.mock("../../../lib/app-entry/codes", () => ({
  APP_ENTRY_MIN_MS: 500,
  requestEntryCode: jest.fn(),
}))
jest.mock("../../../lib/tenants/shop-entry", () => ({
  holdUntil: jest.fn(() => Promise.resolve()),
}))
jest.mock("../app-entry", () => ({ auditEntry: jest.fn(), entryDeps: jest.fn(() => ({})) }))
jest.mock("../../../lib/app-entry/email-hash", () => ({
  directoryEmailHash: () => "hash",
  auditKeyOf: () => "key",
}))
jest.mock("../request", () => ({ loggerOf: () => undefined }))

const request = jest.mocked(requestEntryCode)
const hold = jest.mocked(holdUntil)

function call() {
  let status = 0
  let body: unknown
  const res = {
    setHeader: jest.fn(),
    status(code: number) {
      status = code
      return res
    },
    json(value: unknown) {
      body = value
      return res
    },
  }
  const req = { body: { email: "personel@example.com" } } as unknown as MedusaRequest
  return {
    done: POST(req, res as unknown as MedusaResponse),
    answer: () => ({ status, body }),
  }
}

describe("POST /public/app-entry/code (PR #736 review D1)", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("answers a known and an unknown address the same way, at the same fixed time", async () => {
    request.mockResolvedValueOnce({ outcome: "no_shop" })
    const unknown = call()
    await unknown.done
    request.mockResolvedValueOnce({ outcome: "sent", shops: 2, delivery: Promise.resolve(true) })
    const known = call()
    await known.done

    expect(unknown.answer()).toEqual({ status: 202, body: { sent: true } })
    expect(known.answer()).toEqual(unknown.answer())
    expect(hold.mock.calls.map(([, ms]) => ms)).toEqual([500, 500])
  })

  it("answers App Review's address alike, auditing its fixed code apart (adr/0094 Ek §8)", async () => {
    request.mockResolvedValueOnce({ outcome: "no_shop" })
    const unknown = call()
    await unknown.done
    request.mockResolvedValueOnce({ outcome: "review", shops: 1 })
    const reviewer = call()
    await reviewer.done
    await Promise.resolve()

    expect(reviewer.answer()).toEqual(unknown.answer())
    expect(reviewer.answer()).toEqual({ status: 202, body: { sent: true } })
    expect(hold.mock.calls.map(([, ms]) => ms)).toEqual([500, 500])
    expect(auditEntry).toHaveBeenCalledTimes(1)
    expect(auditEntry).toHaveBeenCalledWith(
      expect.anything(),
      "cp.app_entry.review_code_kept",
      "hash",
      { shops: 1 }
    )
  })

  it("never waits on the lookup: a slow one still answers at the fixed time", async () => {
    // A lookup that has not finished when the answer goes
    let finish: (value: { outcome: "no_shop" }) => void = () => undefined
    request.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    const slow = call()
    await slow.done

    expect(slow.answer()).toEqual({ status: 202, body: { sent: true } })
    expect(hold).toHaveBeenCalledTimes(1)
    finish({ outcome: "no_shop" })
  })

  it("answers the same when the lookup fails, and audits only a code sent", async () => {
    request.mockRejectedValueOnce(new Error("db down"))
    const failed = call()
    await failed.done
    await Promise.resolve()

    expect(failed.answer()).toEqual({ status: 202, body: { sent: true } })
    expect(auditEntry).not.toHaveBeenCalled()
  })
})

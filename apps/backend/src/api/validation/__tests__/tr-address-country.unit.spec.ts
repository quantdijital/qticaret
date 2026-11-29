import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { TR_ADDRESS_MODULE } from "../../../modules/tr-address"
import { validateTrAddresses } from "../tr-address"

const rejectRequest = jest.fn()
jest.mock("../../http/reject", () => ({
  rejectRequest: (...args: unknown[]) => rejectRequest(...args) as unknown,
}))

/**
 * PR #561 review: a country code is stored trimmed and lower-case, so the
 * lira rule, the Turkish reference checks and the payment providers all
 * read the same country; a code that is not two letters is refused.
 */
const lookupAddress = jest.fn(() =>
  Promise.resolve({ province: null, district: null, neighborhood: null })
)

const request = (body: Record<string, unknown>) =>
  ({
    validatedBody: body,
    scope: {
      resolve: (key: string) => {
        if (key === TR_ADDRESS_MODULE) {
          return { lookupAddress }
        }
        throw new Error(`unexpected ${key}`)
      },
    },
  }) as unknown as MedusaRequest

const run = async (body: Record<string, unknown>) => {
  const next = jest.fn()
  await validateTrAddresses(["shipping_address", "billing_address"])(
    request(body),
    {} as MedusaResponse,
    next
  )
  return next
}

beforeEach(() => {
  rejectRequest.mockReset()
  lookupAddress.mockClear()
})

describe("a cart address's country code", () => {
  it("is stored trimmed and lower-case, and read as Turkey", async () => {
    const body = {
      shipping_address: { country_code: "DE\n" },
      billing_address: { country_code: " tr" },
    }
    const next = await run(body)
    expect(next).toHaveBeenCalledWith()
    expect(body.shipping_address.country_code).toBe("de")
    expect(body.billing_address.country_code).toBe("tr")
    // The Turkish one goes through the Turkish reference data
    expect(lookupAddress).toHaveBeenCalledTimes(1)
  })

  it("is refused when it is not two letters", async () => {
    const next = await run({ billing_address: { country_code: "tur" } })
    expect(next).not.toHaveBeenCalled()
    expect(rejectRequest).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      400,
      expect.objectContaining({
        message: "tr_address.country_code_invalid",
        issues: [
          { field: "billing_address.country_code", code: "tr_address.country_code_invalid" },
        ],
      }),
      "tr_address_invalid"
    )
  })
})

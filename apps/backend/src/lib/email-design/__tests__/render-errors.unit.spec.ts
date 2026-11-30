import { platformErrorHandler } from "../../../api/http/error-handler"
import { INTERNAL_ERROR_BODY } from "../../../api/http/error-response"
import { fakeRequest, fakeResponse } from "../../../api/http/__tests__/fakes"
import { logger } from "../../logging"
import { emailBrandOf, EMAIL_DESIGN_DEFAULTS } from "../brand"
import type { DesignInput } from "../mjml"
import { RENDER_FAILED, renderDesign } from "../render"

/**
 * Security review (PR #572, BİLGİ 6): MJML's error text quotes the markup,
 * so the shop's values; it goes to the log, never into the response.
 */

const SECRET = "mjml-said-<b>gizli değer</b>"
const mjml = jest.fn()

jest.mock("mjml", () => ({
  __esModule: true,
  default: (...args: unknown[]): unknown => mjml(...args),
}))

const input: DesignInput = {
  subject: "s",
  preheader: "",
  lang: "tr",
  brand: emailBrandOf(
    { shopName: "M", logoUrl: null, color: "#2f6feb", contactEmail: null, contactPhone: null },
    EMAIL_DESIGN_DEFAULTS
  ),
  blocks: [{ kind: "divider" }],
  footer: { lines: [], unsubscribe: null },
}

async function failure(): Promise<Error> {
  try {
    await renderDesign(input)
  } catch (error) {
    return error as Error
  }
  throw new Error("expected renderDesign to fail")
}

beforeEach(() => {
  jest.spyOn(logger, "error").mockImplementation(() => undefined)
  jest.spyOn(logger, "info").mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
  mjml.mockReset()
})

describe("a failed MJML compile", () => {
  it.each([
    ["reports errors", () => Promise.resolve({ html: "", errors: [{ formattedMessage: SECRET }] })],
    ["throws", () => Promise.reject(new Error(SECRET))],
  ])("throws only a fixed key when MJML %s", async (_label, outcome) => {
    mjml.mockImplementation(outcome)
    const error = await failure()
    expect(error.message).toBe(RENDER_FAILED)
    expect(JSON.stringify(error)).not.toContain("gizli")
    expect(error.message).not.toContain("gizli")
  })

  it("logs only where MJML stumbled (tag and line), never its message", async () => {
    mjml.mockResolvedValue({
      html: "",
      errors: [{ formattedMessage: SECRET, message: SECRET, tagName: "mj-text", line: 12 }],
    })
    await failure()
    const logged = JSON.stringify((logger.error as jest.Mock).mock.calls)
    expect(logged).not.toContain("gizli")
    expect(logged).toContain('"tagName":"mj-text"')
    expect(logged).toContain('"line":12')
  })

  it("answers the render route with the generic 500, no MJML text", async () => {
    mjml.mockResolvedValue({ html: "", errors: [{ formattedMessage: SECRET }] })
    const error = await failure()
    const req = fakeRequest({
      path: "/admin/bulk-messages/cmp_1/render",
      requestId: "req-12345678",
    })
    const response = fakeResponse()
    platformErrorHandler(error, req, response.res, jest.fn())
    expect(response.status()).toBe(500)
    expect(response.body()).toEqual({ ...INTERNAL_ERROR_BODY, request_id: "req-12345678" })
    expect(JSON.stringify(response.body())).not.toContain("gizli")
  })
})

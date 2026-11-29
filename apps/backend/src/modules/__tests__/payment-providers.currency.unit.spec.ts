import {
  fakeIyzicoAccount,
  fakePaytrAccount,
  startFakeIyzico,
  startFakePaytr,
} from "@qticaret/testing"
import type { FakeIyzico, FakePaytr } from "@qticaret/testing"
import { HOSTED_CHECKOUT } from "../../lib/payments/checkout"
import type { HostedCheckout } from "../../lib/payments/checkout"
import * as iyzicoAccount from "../payment-iyzico/account"
import IyzicoProviderService from "../payment-iyzico/service"
import * as paytrAccount from "../payment-paytr/account"
import PaytrProviderService from "../payment-paytr/service"

jest.mock("../payment-paytr/account", () => ({
  storedPaytrAccount: jest.fn(),
  storedPaymentSettings: jest.fn(),
  isRecordedForRefund: jest.fn().mockResolvedValue(false),
}))
jest.mock("../payment-iyzico/account", () => ({
  storedIyzicoAccount: jest.fn(),
  storedPaymentSettings: jest.fn(),
  isRecordedForRefund: jest.fn().mockResolvedValue(false),
}))

/**
 * docs/24 §3 D1-4: a foreign-currency (international) cart is paid in its
 * currency, on the provider's English page, in one payment; a lira cart
 * as before; a currency the provider does not take is refused before any
 * call. The amount is the cart's, from the server: what the session sends
 * is exactly it, in the cart's currency's minor units.
 */

const SETTINGS = { installments_enabled: true, max_installment: 6, card_provider: null }
const CONTEXT: Record<string, unknown> = { [HOSTED_CHECKOUT]: true }

const checkout: HostedCheckout = {
  email: "jane.doe@example.com",
  buyer: {
    first_name: "Jane",
    last_name: "Doe",
    phone: "+49 30 1234567",
    address_1: "Unter den Linden 1",
    city: "Berlin",
    province: null,
    postal_code: "10117",
    country_code: "de",
  },
  ip: "85.105.10.20",
  return_urls: {
    success: "http://localhost:8000/en/odeme/tamam",
    failure: "http://localhost:8000/en/odeme/hata",
  },
  basket: [
    { id: "cali_1", kind: "item", name: "Ceramic mug", quantity: 3, amount: 2500 },
    { id: "casm_1", kind: "shipping", name: "Shipping", quantity: 1, amount: 956 },
  ],
}

const reasonOf = (run: Promise<unknown>) =>
  run.then(
    () => "no error",
    (error: unknown) => (error as { safeMessage?: string }).safeMessage ?? String(error)
  )

describe("PayTR by currency", () => {
  const provider = new PaytrProviderService({})
  const keys = fakePaytrAccount()
  let fake: FakePaytr
  const start = (currency: string, session: string) =>
    provider.initiatePayment({
      amount: 34.56,
      currency_code: currency,
      data: { session_id: session, checkout },
      context: CONTEXT,
    })
  const tokenFields = () =>
    fake.requests.filter((request) => request.path === "/odeme/api/get-token").at(-1)?.fields

  beforeAll(async () => {
    fake = await startFakePaytr(keys)
    process.env["PAYTR_BASE_URL"] = fake.url
    jest.mocked(paytrAccount.storedPaytrAccount).mockResolvedValue({ ...keys, testMode: true })
    jest.mocked(paytrAccount.storedPaymentSettings).mockResolvedValue(SETTINGS)
  })

  afterAll(async () => {
    delete process.env["PAYTR_BASE_URL"]
    await fake.close()
  })

  beforeEach(() => {
    fake.requests.length = 0
  })

  it("sends a lira cart as TL on the Turkish page, with the shop's installments", async () => {
    await start("try", "payses_01TRY")

    expect(tokenFields()).toMatchObject({
      currency: "TL",
      lang: "tr",
      payment_amount: "3456",
      no_installment: "0",
      max_installment: "6",
    })
  })

  it.each([
    ["usd", "USD"],
    ["eur", "EUR"],
  ])(
    "sends a %s cart in its currency, on the English page, in one payment",
    async (code, paytr) => {
      const { data = {} } = await start(code, `payses01${paytr}`)

      expect(tokenFields()).toMatchObject({
        currency: paytr,
        lang: "en",
        payment_amount: "3456",
        no_installment: "1",
        max_installment: "0",
      })
      expect(fake.payments.get(`payses01${paytr}`)).toMatchObject({ currency: paytr, lang: "en" })
      // A line its quantity does not divide names its pieces in English
      expect(
        JSON.parse(Buffer.from(tokenFields()?.["user_basket"] ?? "", "base64").toString("utf8"))
      ).toEqual([
        ["Ceramic mug (3 pcs)", "25.00", 1],
        ["Shipping", "9.56", 1],
      ])
      // PayTR's answer in that currency matches the session: the order may be placed
      fake.pay(String(data["merchant_oid"]))
      expect((await provider.authorizePayment({ data })).status).toBe("captured")
    }
  )

  it("refuses a currency PayTR does not take before asking PayTR", async () => {
    expect(await reasonOf(start("jpy", "payses_01JPY"))).toBe("payments.currency_unsupported")
    expect(fake.requests).toHaveLength(0)
  })
})

describe("iyzico by currency", () => {
  const provider = new IyzicoProviderService({})
  const keys = fakeIyzicoAccount()
  let fake: FakeIyzico
  const start = (currency: string, session: string) =>
    provider.initiatePayment({
      amount: 34.56,
      currency_code: currency,
      data: { session_id: session, checkout },
      context: CONTEXT,
    })
  const formOf = (data: Record<string, unknown> | undefined) =>
    fake.forms.get(String(data?.["token"]))

  beforeAll(async () => {
    fake = await startFakeIyzico(keys)
    process.env["IYZICO_BASE_URL"] = fake.url
    jest.mocked(iyzicoAccount.storedIyzicoAccount).mockResolvedValue({ ...keys, testMode: true })
    jest.mocked(iyzicoAccount.storedPaymentSettings).mockResolvedValue(SETTINGS)
  })

  afterAll(async () => {
    delete process.env["IYZICO_BASE_URL"]
    await fake.close()
  })

  beforeEach(() => {
    fake.requests.length = 0
  })

  it("opens a lira cart's form in TRY, in Turkish, with the shop's installments", async () => {
    const { data } = await start("try", "payses_01K8ZB2X9Q6J4V7W3N5R0TTRY")

    expect(formOf(data)).toMatchObject({
      currency: "TRY",
      locale: "tr",
      price: "34.56",
      enabledInstallments: [1, 2, 3, 6],
    })
  })

  it.each([
    ["usd", "USD"],
    ["eur", "EUR"],
  ])("opens a %s cart's form in its currency, in English, in one payment", async (code, iso) => {
    const { data = {} } = await start(code, `payses_01K8ZB2X9Q6J4V7W3N5R0T${iso}`)

    expect(formOf(data)).toMatchObject({
      currency: iso,
      locale: "en",
      price: "34.56",
      paidPrice: "34.56",
      enabledInstallments: [1],
    })
    fake.pay(String(data["token"]))
    expect((await provider.authorizePayment({ data })).status).toBe("captured")
  })

  it("refuses a currency iyzico does not take before asking iyzico", async () => {
    expect(await reasonOf(start("jpy", "payses_01JPY"))).toBe("payments.currency_unsupported")
    expect(fake.requests).toHaveLength(0)
  })
})

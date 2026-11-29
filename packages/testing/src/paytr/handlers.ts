import { randomBytes } from "node:crypto"
import { cardOfPayment, maskedPan } from "./cards"
import type { CardOutcome, FakeCard } from "./cards"
import { TEST_RATES } from "./rates"
import type { InstallmentRates } from "./rates"
import { paytrSign } from "./signing"
import { fakeStatement } from "./statement"
import type { PaytrAccount } from "./signing"

export { FAKE_INSTALLMENT_RATES } from "./rates"

/**
 * The fake PayTR's answers per API (dev.paytr.com, 2026-10-27): the
 * signature and the account checked first, then the payment it knows.
 */

export interface FakePayment {
  merchantOid: string
  /** Kuruş the shop asked for. */
  paymentAmount: number
  /** Kuruş charged, surcharge included. */
  totalAmount: number
  currency: string
  /** The language the shop asked the page in (`lang`, `tr` when not sent). */
  lang?: "tr" | "en"
  testMode: boolean
  installments: number
  status: "pending" | "success" | "failed"
  /** When it was paid (ms), for the statement. */
  paidAt?: number
  /** The shop answered "OK" to the notification; refunds need it (`007`). */
  notified: boolean
  refunds: { amount: number; referenceNo: string | null }[]
  /** The iFrame's token, and where the form sends the shopper back. */
  formToken: string
  okUrl: string
  failUrl: string
  /** The most installments the shop allows for this payment (`max_installment`, 0 = PayTR's). */
  maxInstallment: number
  /** The card it was paid with; a World card when a test paid it without the form. */
  card?: FakeCard
  /** The shopper's phone from the token request, masked on the 3-D Secure page. */
  phone?: string
  /** A card waiting at its bank's 3-D Secure step. */
  secure?: SecureStep
}

/** What the card form leaves for the 3-D Secure page to finish. */
export interface SecureStep {
  card: FakeCard
  outcome: CardOutcome
  installments: number
  totalAmount: number
  /** The hidden test flag: paid, but the notification never reaches the shop. */
  lost: boolean
}

const TURKEY_MS = 3 * 60 * 60 * 1000

/** "2026-10-27 12:00:00" in Turkish time, as the status query dates a refund. */
const turkishMoment = (at: number): string =>
  new Date(at + TURKEY_MS).toISOString().slice(0, 19).replace("T", " ")

export type Fields = Record<string, string>
export interface Reply {
  status?: number
  body: unknown
}

const LIRA = /^\d{1,13}(\.\d{1,2})?$/

const CURRENCIES = new Set(["TL", "EUR", "USD", "GBP", "RUB"])
const LANGUAGES = new Set(["tr", "en"])

/** "10,8" for 1080 kuruş: the status query writes lira with a comma (dev.paytr.com). */
const commaLira = (kurus: number): string => {
  const fraction = String(kurus % 100)
    .padStart(2, "0")
    .replace(/0+$/, "")
  return fraction === ""
    ? String(Math.floor(kurus / 100))
    : `${String(Math.floor(kurus / 100))},${fraction}`
}
const dotLira = (kurus: number): string =>
  `${String(Math.floor(kurus / 100))}.${String(kurus % 100).padStart(2, "0")}`

const error = (errNo: string, message: string): Reply => ({
  body: { status: "error", err_no: errNo, err_msg: message },
})

/** A refund as it happened (ms), for the statement. */
export interface FakeRefundEntry {
  merchantOid: string
  amount: number
  at: number
}

export function createFakePaytrHandlers(
  account: PaytrAccount,
  payments: Map<string, FakePayment>,
  refundLog: FakeRefundEntry[],
  rates: InstallmentRates = TEST_RATES
) {
  const signed = (fields: Fields, parts: readonly string[]) =>
    fields["paytr_token"] === paytrSign(account, parts)

  const token = (fields: Fields): Reply => {
    const parts = [
      fields["merchant_id"] ?? "",
      fields["user_ip"] ?? "",
      fields["merchant_oid"] ?? "",
      fields["email"] ?? "",
      fields["payment_amount"] ?? "",
      fields["user_basket"] ?? "",
      fields["no_installment"] ?? "",
      fields["max_installment"] ?? "",
      fields["currency"] ?? "",
      fields["test_mode"] ?? "",
    ]
    const required = [
      "user_name",
      "user_address",
      "user_phone",
      "merchant_ok_url",
      "merchant_fail_url",
    ]
    const missing = required.find((name) => !fields[name])
    if (fields["merchant_id"] !== account.merchantId || missing) {
      const field = missing ?? "merchant_id"
      return { body: { status: "failed", reason: `Zorunlu alan degeri gecersiz: ${field}` } }
    }
    if (!signed(fields, parts)) {
      return { body: { status: "failed", reason: "paytr_token gecersiz" } }
    }
    const oid = fields["merchant_oid"] ?? ""
    const amount = Number(fields["payment_amount"])
    if (!/^[A-Za-z0-9]{1,64}$/.test(oid) || !Number.isSafeInteger(amount) || amount < 100) {
      return { body: { status: "failed", reason: "Zorunlu alan degeri gecersiz: merchant_oid" } }
    }
    // PayTR's currencies and page languages (dev.paytr.com): anything else is refused
    if (!CURRENCIES.has(fields["currency"] ?? "TL")) {
      return { body: { status: "failed", reason: "Zorunlu alan degeri gecersiz: currency" } }
    }
    if (!LANGUAGES.has(fields["lang"] ?? "tr")) {
      return { body: { status: "failed", reason: "Zorunlu alan degeri gecersiz: lang" } }
    }
    const basket: unknown = JSON.parse(
      Buffer.from(fields["user_basket"] ?? "", "base64").toString()
    )
    if (!Array.isArray(basket) || basket.length === 0) {
      return { body: { status: "failed", reason: "Zorunlu alan degeri gecersiz: user_basket" } }
    }
    const formToken = randomBytes(26).toString("hex")
    payments.set(oid, {
      merchantOid: oid,
      paymentAmount: amount,
      totalAmount: amount,
      currency: fields["currency"] ?? "TL",
      lang: fields["lang"] === "en" ? "en" : "tr",
      testMode: fields["test_mode"] === "1",
      installments: 1,
      status: "pending",
      notified: false,
      refunds: [],
      formToken,
      okUrl: fields["merchant_ok_url"] ?? "",
      failUrl: fields["merchant_fail_url"] ?? "",
      maxInstallment: fields["no_installment"] === "1" ? 1 : Number(fields["max_installment"] ?? 0),
      phone: fields["user_phone"] ?? "",
    })
    return { body: { status: "success", token: formToken } }
  }

  const status = (fields: Fields): Reply => {
    const oid = fields["merchant_oid"] ?? ""
    if (fields["merchant_id"] !== account.merchantId) {
      return error("001", "Gecersiz istek veya magaza aktif degil")
    }
    if (!signed(fields, [account.merchantId, oid])) {
      return error("003", "paytr_token gonderilmedi veya gecersiz")
    }
    const payment = payments.get(oid)
    if (payment?.status !== "success") {
      return error("004", "merchant_oid ile basarili odeme bulunamadi")
    }
    const refunded = payment.refunds.reduce((sum, entry) => sum + entry.amount, 0)
    const card = cardOfPayment(payment)
    // When each refund was made: the statement's log keeps the times, in order
    const times = refundLog.filter((entry) => entry.merchantOid === oid).map((entry) => entry.at)
    return {
      body: {
        status: "success",
        payment_amount: commaLira(payment.paymentAmount),
        payment_total: commaLira(payment.totalAmount),
        currency: payment.currency,
        taksit: String(payment.installments > 1 ? payment.installments : 0),
        kart_marka: card.brand,
        masked_pan: maskedPan(card),
        odeme_tipi: "KART",
        test_mode: payment.testMode ? "1" : "0",
        net_tutar: dotLira(payment.totalAmount - refunded),
        kesinti_tutari: "0.00",
        ...(payment.refunds.length === 0
          ? {}
          : {
              returns: payment.refunds.map((entry, index) => ({
                return_amount: dotLira(entry.amount),
                return_date: turkishMoment(times[index] ?? payment.paidAt ?? Date.now()),
                ...(entry.referenceNo ? { reference_no: entry.referenceNo } : {}),
              })),
            }),
      },
    }
  }

  const refund = (fields: Fields): Reply => {
    const oid = fields["merchant_oid"] ?? ""
    const amountText = fields["return_amount"] ?? ""
    if (fields["merchant_id"] !== account.merchantId) {
      return error("001", "Gecersiz istek veya magaza aktif degil")
    }
    if (!LIRA.test(amountText)) {
      return error("003", "return_amount gonderilmedi veya gecersiz")
    }
    if (!signed(fields, [account.merchantId, oid, amountText])) {
      return error("004", "paytr_token gonderilmedi veya gecersiz")
    }
    const payment = payments.get(oid)
    if (payment?.status !== "success") {
      return error("005", "merchant_oid ile basarili odeme bulunamadi")
    }
    if (!payment.notified) {
      return error("007", "Odeme siteye bildirilmedi")
    }
    const [lira = "0", fraction = ""] = amountText.split(".")
    const amount = Number(lira) * 100 + Number(fraction.padEnd(2, "0"))
    const refunded = payment.refunds.reduce((sum, entry) => sum + entry.amount, 0)
    if (refunded + amount > payment.paymentAmount) {
      return error("009", "Toplam iade tutari odeme tutarindan fazla olamaz")
    }
    const referenceNo = fields["reference_no"] ?? null
    payment.refunds.push({ amount, referenceNo })
    refundLog.push({ merchantOid: oid, amount, at: Date.now() })
    return {
      body: {
        status: "success",
        is_test: payment.testMode ? 1 : 0,
        merchant_oid: oid,
        return_amount: amountText,
        ...(referenceNo ? { reference_no: referenceNo } : {}),
      },
    }
  }

  const installments = (fields: Fields): Reply => {
    if (fields["merchant_id"] !== account.merchantId) {
      return error("001", "Gecersiz istek veya magaza aktif degil")
    }
    if (!signed(fields, [account.merchantId, fields["request_id"] ?? ""])) {
      return error("004", "paytr_token gonderilmedi veya gecersiz")
    }
    return {
      body: {
        status: "success",
        request_id: fields["request_id"],
        max_inst_non_bus: "12",
        oranlar: rates,
      },
    }
  }

  return {
    "/odeme/api/get-token": token,
    "/odeme/durum-sorgu": status,
    "/odeme/iade": refund,
    "/odeme/taksit-oranlari": installments,
    "/rapor/islem-dokumu": fakeStatement(account, payments, refundLog),
  } as Readonly<Record<string, (fields: Fields) => Reply>>
}

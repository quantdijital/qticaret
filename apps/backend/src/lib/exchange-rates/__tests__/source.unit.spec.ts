import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Transport } from "../../clients/transport"
import {
  TCMB_TODAY_URL,
  exchangeRateSource,
  fixedRateSource,
  parseTcmbXml,
  tcmbSource,
  useExchangeRateSource,
} from "../source"

const XML = readFileSync(join(__dirname, "fixtures", "tcmb-today.xml"), "utf8")

/** docs/24 §3 D1-2: the TCMB's daily `today.xml`. */
describe("parseTcmbXml", () => {
  it("reads the bulletin's day and the forex rates per one unit", () => {
    expect(parseTcmbXml(XML, ["usd", "eur"])).toEqual({
      source: "tcmb",
      rate_date: "2026-11-27",
      rates: {
        usd: { forex_buying: "42.4012", forex_selling: "42.4776" },
        eur: { forex_buying: "49.1123", forex_selling: "49.2008" },
      },
    })
  })

  it("leaves out a currency quoted per more than one unit, one not there, and a bad code", () => {
    expect(parseTcmbXml(XML, ["jpy", "gbp", "u$d"]).rates).toEqual({})
  })

  it("leaves out a currency whose rate is missing, zero or not a number", () => {
    const broken = XML.replace(
      "<ForexSelling>42.4776</ForexSelling>",
      "<ForexSelling></ForexSelling>"
    )
      .replace("<ForexBuying>49.1123</ForexBuying>", "<ForexBuying>0</ForexBuying>")
      .replace("<ForexBuying>27.5203</ForexBuying>", "<ForexBuying>abc</ForexBuying>")
    expect(parseTcmbXml(broken, ["usd", "eur", "aud"]).rates).toEqual({})
  })

  it("refuses a file without the bulletin's date", () => {
    expect(() => parseTcmbXml("<html>bakım</html>", ["usd"])).toThrow(
      "exchange_rates.tcmb_unreadable"
    )
  })
})

describe("tcmbSource", () => {
  it("fetches today's file and reads USD and EUR", async () => {
    const transport = jest.fn<ReturnType<Transport>, Parameters<Transport>>().mockResolvedValue({
      status: 200,
      header: () => null,
      text: XML,
    })
    const sheet = await tcmbSource(transport).latest()
    expect(transport).toHaveBeenCalledWith(
      expect.objectContaining({ url: TCMB_TODAY_URL, method: "GET" })
    )
    expect(sheet.rates["usd"]?.forex_selling).toBe("42.4776")
  })

  it("fails on an answer other than 200 and on a network error, writing nothing", async () => {
    const down: Transport = () => Promise.resolve({ status: 503, header: () => null, text: "" })
    await expect(tcmbSource(down).latest()).rejects.toThrow("exchange_rates.tcmb_status_503")
    const offline: Transport = () => Promise.reject(new Error("ECONNRESET"))
    await expect(tcmbSource(offline).latest()).rejects.toThrow("ECONNRESET")
  })
})

describe("exchangeRateSource", () => {
  afterEach(() => {
    useExchangeRateSource(null)
  })

  it("is the TCMB unless a test puts a fake in its place", async () => {
    expect(exchangeRateSource().id).toBe("tcmb")
    const sheet = { source: "fake", rate_date: "2026-11-27", rates: {} }
    useExchangeRateSource(fixedRateSource(sheet))
    expect(exchangeRateSource().id).toBe("fake")
    await expect(exchangeRateSource().latest()).resolves.toBe(sheet)
  })
})

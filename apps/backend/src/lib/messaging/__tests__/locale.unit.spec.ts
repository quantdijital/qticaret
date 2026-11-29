import { departureTime } from "../../booking/message-facts"
import { ORDER_LOCALE_KEY, isMessageLocale, messageLocaleOf } from "../locale"

/** docs/24 E2: which language an order's messages are in. */
describe("messageLocaleOf", () => {
  it("is Turkish for an order without a language, as before", () => {
    expect(messageLocaleOf(null)).toBe("tr")
    expect(messageLocaleOf(undefined, {})).toBe("tr")
    expect(messageLocaleOf({ other: "en" })).toBe("tr")
  })

  it("reads the order's recorded language under the server's key", () => {
    expect(ORDER_LOCALE_KEY).toBe("qt_locale")
    expect(messageLocaleOf({ qt_locale: "en" })).toBe("en")
    expect(messageLocaleOf({ qt_locale: "tr" })).toBe("tr")
  })

  it("takes the first that has one: the order's, then its cart's", () => {
    expect(messageLocaleOf(null, { qt_locale: "en" })).toBe("en")
    expect(messageLocaleOf({ qt_locale: "tr" }, { qt_locale: "en" })).toBe("tr")
  })

  it("is Turkish for a language the catalog has no texts for, or a mistyped one", () => {
    expect(messageLocaleOf({ qt_locale: "de" })).toBe("tr")
    expect(messageLocaleOf({ qt_locale: "EN" })).toBe("tr")
    expect(messageLocaleOf({ qt_locale: ["en"] })).toBe("tr")
    expect(isMessageLocale("en-US")).toBe(false)
  })
})

describe("departureTime", () => {
  const at = new Date("2027-05-12T05:30:00Z")

  it("writes the time in Turkish by default", () => {
    expect(departureTime(at, "Europe/Istanbul")).toBe("12 Mayıs 2027 Çarşamba 08:30")
  })

  it("writes it in English for an English order", () => {
    // ICU versions differ on the comma after the weekday
    expect(departureTime(at, "Europe/Istanbul", "en-GB")).toMatch(
      /^Wednesday,? 12 May 2027 at 08:30$/
    )
  })
})

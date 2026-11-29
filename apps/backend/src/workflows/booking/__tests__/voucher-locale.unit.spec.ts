import type { MedusaContainer } from "@medusajs/framework/types"
import { departureTime } from "../../../lib/booking/message-facts"
import { BOOKING_MODULE } from "../../../modules/booking"
import { bookingSheet } from "../sheet"
import type { BookingSheet } from "../sheet"
import { checkVoucher, orderVouchers } from "../voucher"

jest.mock("../sheet", () => ({ bookingSheet: jest.fn() }))

const STARTS_AT = new Date("2027-05-14T06:30:00Z")

const SHEET: BookingSheet = {
  booking_id: "bkng_1",
  order_id: "order_1",
  status: "confirmed",
  created_at: new Date("2027-04-01T10:00:00Z"),
  departures: [
    {
      use_id: "bkuse_1",
      slot_id: "bkslot_1",
      product_title: "Cappadocia Balloon Tour",
      meeting_point: null,
      starts_at: STARTS_AT,
      when: departureTime(STARTS_AT, "Europe/Istanbul"),
      timezone: "Europe/Istanbul",
      units: 3,
      cancelled: false,
      reminded: false,
      reminder_days: 1,
      terms: [],
    },
  ],
}

function containerFor(metadata: Record<string, unknown> | null) {
  const service = {
    listBookings: jest.fn().mockResolvedValue([{ id: "bkng_1" }]),
    ensureVoucher: jest.fn().mockResolvedValue("ABCDEFGHJKMNPQRS"),
    bookingByVoucher: jest.fn().mockResolvedValue({ id: "bkng_1" }),
  }
  const query = {
    graph: jest.fn().mockResolvedValue({ data: [{ id: "order_1", display_id: 7, metadata }] }),
  }
  return {
    resolve: (key: string) => (key === BOOKING_MODULE ? service : query),
  } as unknown as MedusaContainer
}

describe("a booking's voucher in the order's language (docs/24 §3 E, E4)", () => {
  beforeEach(() => {
    ;(bookingSheet as jest.Mock).mockResolvedValue(SHEET)
  })

  it("writes an English order's departure time in English, in the product's zone", async () => {
    const [voucher] = await orderVouchers(containerFor({ qt_locale: "en" }), "order_1")
    expect(voucher?.departures[0]?.when).toBe("Friday, 14 May 2027 at 09:30")
    // The rest is the same voucher: number, code, status, ISO time, places
    expect(voucher).toMatchObject({
      order_number: "7",
      status: "valid",
      code: "ABCD-EFGH-JKMN-PQRS",
      departures: [{ starts_at: "2027-05-14T06:30:00.000Z", units: 3, meeting_point: null }],
    })
  })

  it("writes Turkish for a language it has no texts for", async () => {
    const [voucher] = await orderVouchers(containerFor({ qt_locale: "de" }), "order_1")
    expect(voucher?.departures[0]?.when).toBe("14 Mayıs 2027 Cuma 09:30")
  })

  it("keeps staff's code check in Turkish for an English order", async () => {
    const check = await checkVoucher(containerFor({ qt_locale: "en" }), "ABCD-EFGH-JKMN-PQRS")
    expect(check.status).toBe("valid")
    expect(check.status !== "unknown" && check.departures[0]?.when).toBe("14 Mayıs 2027 Cuma 09:30")
  })
})

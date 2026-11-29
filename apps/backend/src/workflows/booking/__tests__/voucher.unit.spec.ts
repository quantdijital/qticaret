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
      product_title: "Kapadokya Balon Turu",
      meeting_point: "Göreme Meydanı",
      starts_at: STARTS_AT,
      // As the sheet writes it: Turkish, in the product's zone
      when: departureTime(STARTS_AT, "Europe/Istanbul"),
      timezone: "Europe/Istanbul",
      units: 2,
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
    graph: jest.fn().mockResolvedValue({ data: [{ id: "order_1", display_id: 1042, metadata }] }),
  }
  return {
    resolve: (key: string) => (key === BOOKING_MODULE ? service : query),
  } as unknown as MedusaContainer
}

/** The Turkish voucher as it was before E4 (docs/24 §3 E): kept as it is. */
const TURKISH_VOUCHER = [
  {
    order_number: "1042",
    status: "valid",
    code: "ABCD-EFGH-JKMN-PQRS",
    departures: [
      {
        title: "Kapadokya Balon Turu",
        when: "14 Mayıs 2027 Cuma 09:30",
        starts_at: "2027-05-14T06:30:00.000Z",
        meeting_point: "Göreme Meydanı",
        units: 2,
        cancelled: false,
      },
    ],
  },
]

describe("a booking's voucher (adr/0076 Ek D7b)", () => {
  beforeEach(() => {
    ;(bookingSheet as jest.Mock).mockResolvedValue(SHEET)
  })

  it("writes a Turkish order's voucher as before", async () => {
    await expect(orderVouchers(containerFor(null), "order_1")).resolves.toEqual(TURKISH_VOUCHER)
    await expect(orderVouchers(containerFor({ qt_locale: "tr" }), "order_1")).resolves.toEqual(
      TURKISH_VOUCHER
    )
  })

  it("shows staff the code's booking in Turkish", async () => {
    const check = await checkVoucher(containerFor(null), "ABCD-EFGH-JKMN-PQRS")
    expect(check).toEqual({
      status: "valid",
      booking_id: "bkng_1",
      order_id: "order_1",
      order_number: "1042",
      departures: TURKISH_VOUCHER[0]?.departures,
    })
  })
})

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { bookingFlow } from "../../../lib/booking/flow"
import { logger } from "../../../lib/logging"
import type {
  BookingCancelVars,
  BookingDepartureVars,
  BookingVars,
} from "../../../lib/messaging/templates"
import { bookingCancelReference } from "../../../lib/orders/locks"
import { BOOKING_MODULE } from "../../../modules/booking"
import type BookingModuleService from "../../../modules/booking/service"
import { ORDER_REFUNDS_MODULE } from "../../../modules/order-refunds"
import type OrderRefundsModuleService from "../../../modules/order-refunds/service"
import { bookingSheet } from "../../booking/sheet"
import type { BookingSheet, SheetDeparture } from "../../booking/sheet"
import type { MessageLocale } from "../../../lib/errors/messages"
import { departureTime } from "../../../lib/booking/message-facts"
import {
  DATE_LOCALE_TAGS,
  DEFAULT_MESSAGE_LOCALE,
  messageLocaleOf,
} from "../../../lib/messaging/locale"
import { orderUrlOf } from "./order"
import { greetingIn, localeField, moneyOfMinor, personName } from "./types"
import type { Loaded } from "./types"

type Container = Pick<MedusaContainer, "resolve">

/**
 * A dated order's messages read from its booking (adr/0076 §8, Ek D7b):
 * the confirmation and the reminder from the booking (and one departure),
 * a cancel from the departure's use row. Places are counted; no
 * traveler's name, birth date or document goes in a message.
 */

interface OrderRow {
  id: string
  display_id: number
  email: string | null
  customer_id: string | null
  currency_code?: string | null
  shipping_address?: { first_name?: string | null } | null
  billing_address?: { first_name?: string | null } | null
  metadata?: Record<string, unknown> | null
}

async function orderOf(container: Container, orderId: string): Promise<OrderRow | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "email",
      "customer_id",
      "currency_code",
      "shipping_address.first_name",
      "billing_address.first_name",
      // The order's language (docs/24 E2)
      "metadata",
    ],
    filters: { id: orderId },
  })
  // Typed as the whole Order in CI; only these fields are read
  return (data as unknown as OrderRow[])[0] ?? null
}

const greetingOf = (order: OrderRow, locale: MessageLocale): string =>
  personName(order.shipping_address?.first_name) ??
  personName(order.billing_address?.first_name) ??
  greetingIn(locale)

/** The departure's time as the order's language writes it; the sheet's Turkish one as it was. */
const whenIn = (departure: SheetDeparture, locale: MessageLocale): string =>
  locale === DEFAULT_MESSAGE_LOCALE
    ? departure.when
    : departureTime(departure.starts_at, departure.timezone, DATE_LOCALE_TAGS[locale])

export const departureVars = (
  departure: SheetDeparture,
  locale: MessageLocale = DEFAULT_MESSAGE_LOCALE
): BookingDepartureVars => ({
  title: departure.product_title,
  when: whenIn(departure, locale),
  meetingPoint: departure.meeting_point,
  units: departure.units,
})

const recipientsOf = (order: OrderRow) => ({
  recipients: { email: order.email },
  receiverId: order.customer_id,
})

/** The booking's live departures as a confirmation or reminder says them, or null. */
async function bookingMessage(
  container: Container,
  sheet: BookingSheet,
  departures: SheetDeparture[],
  resourceType: string
): Promise<Loaded<BookingVars> | null> {
  const order = await orderOf(container, sheet.order_id)
  const first = departures[0]
  if (!order || !first) {
    return null
  }
  // Ek basit yol: without vouchers no link, the shop's note ("" for the default) in its place
  const flow = await bookingFlow(container)
  const locale = messageLocaleOf(order.metadata)
  return {
    vars: {
      number: String(order.display_id),
      customerName: greetingOf(order, locale),
      departures: departures.map((departure) => departureVars(departure, locale)),
      when: whenIn(first, locale),
      terms: first.terms.map((term) => ({ days: term.days_before, percent: term.fee_percent })),
      voucherUrl: flow.voucher_enabled
        ? await orderUrlOf(container, order, "/voucher", locale)
        : null,
      // The shop's own note is Turkish until it can write one per language (E3)
      voucherOffNote: flow.voucher_enabled
        ? null
        : locale === DEFAULT_MESSAGE_LOCALE
          ? (flow.voucher_off_note ?? "")
          : "",
      onlineCancel: flow.online_cancel_enabled,
      orderUrl: await orderUrlOf(container, order, "", locale),
    },
    ...recipientsOf(order),
    resourceType,
    ...localeField(locale),
  }
}

/** "Rezervasyonunuz onaylandı" for a confirmed booking; its voucher code made now. */
export async function loadBookingConfirmed(
  container: Container,
  bookingId: string
): Promise<Loaded<BookingVars> | null> {
  const sheet = await bookingSheet(container, bookingId)
  const live = sheet?.departures.filter((each) => !each.cancelled) ?? []
  if (sheet?.status !== "confirmed" || live.length === 0) {
    logger.info({
      event: "messaging.not_sent",
      template: "booking.confirmed",
      reason: "no_booking",
    })
    return null
  }
  // A shop without vouchers makes no code (Ek basit yol)
  if ((await bookingFlow(container)).voucher_enabled) {
    await container.resolve<BookingModuleService>(BOOKING_MODULE).ensureVoucher(sheet.booking_id)
  }
  return bookingMessage(container, sheet, live, "booking")
}

/** The departure a use row is, on its booking's sheet. */
async function departureOf(container: Container, useId: string) {
  const [use] = await container
    .resolve<BookingModuleService>(BOOKING_MODULE)
    .listBookingSlotUses({ id: useId }, { take: 1, select: ["id", "booking_id"] })
  const sheet = use ? await bookingSheet(container, use.booking_id) : null
  const departure = sheet?.departures.find((each) => each.use_id === useId)
  return sheet && departure ? { sheet, departure } : null
}

/** "Kalkışınız yaklaşıyor" for one departure; none once it is cancelled or past. */
export async function loadBookingReminder(
  container: Container,
  useId: string,
  now = new Date()
): Promise<Loaded<BookingVars> | null> {
  const found = await departureOf(container, useId)
  if (!found || found.departure.cancelled || found.departure.starts_at <= now) {
    logger.info({ event: "messaging.not_sent", template: "booking.reminder", reason: "not_live" })
    return null
  }
  return bookingMessage(container, found.sheet, [found.departure], "booking_slot_use")
}

/** What the departure's refund sent back, in the order's currency, from the refunds' ledger; null: none. */
async function refundOf(
  container: Container,
  useId: string,
  currencyCode: string | null | undefined
): Promise<string | null> {
  const [entry] = await container
    .resolve<OrderRefundsModuleService>(ORDER_REFUNDS_MODULE)
    .listOrderRefunds({ reference: bookingCancelReference(useId) }, { take: 1 })
  const amount = entry && entry.status !== "failed" ? entry.amount : 0
  return amount > 0 ? moneyOfMinor(amount, currencyCode) : null
}

/**
 * A cancelled departure's message (the shopper's, staff's, or the whole
 * departure the shop called off): the refund from the ledger, or that the
 * shop gives it back by hand (`extra.by_hand`, the event's word).
 */
export async function loadBookingCancel(
  container: Container,
  useId: string,
  extra: Readonly<Record<string, string>>
): Promise<Loaded<BookingCancelVars> | null> {
  const found = await departureOf(container, useId)
  const order = found?.departure.cancelled ? await orderOf(container, found.sheet.order_id) : null
  if (!found || !order) {
    return null
  }
  const byHand = extra["by_hand"] === "1"
  const locale = messageLocaleOf(order.metadata)
  return {
    vars: {
      number: String(order.display_id),
      customerName: greetingOf(order, locale),
      departure: departureVars(found.departure, locale),
      refund: byHand ? null : await refundOf(container, useId, order.currency_code),
      byHand,
      orderUrl: await orderUrlOf(container, order, "", locale),
    },
    ...recipientsOf(order),
    resourceType: "booking_slot_use",
    ...localeField(locale),
  }
}

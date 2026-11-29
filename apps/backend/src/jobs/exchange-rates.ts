import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { errorSummary, logger } from "../lib/logging"
import { notificationText } from "../lib/notifications/messages"
import { internationalSalesOn, internationalSettings } from "../workflows/international/gate"
import { refreshExchangePricesWorkflow } from "../workflows/international/exchange-prices"
import { forgetStoreMarkets } from "../workflows/international/markets"

/** Tells every admin, in the panel's bell, that today's rate was not taken: yesterday's prices stay. */
async function alertFailed(container: MedusaContainer, currency: string): Promise<void> {
  await container
    .resolve(Modules.NOTIFICATION)
    .createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      trigger_type: "exchange_rates.refresh_failed",
      data: {
        kind: "exchange_rates",
        currency,
        ...notificationText("exchange_rates.refresh_failed", { currency: currency.toUpperCase() }),
      },
    })
    .catch((error: unknown) => {
      logger.warn({ event: "exchange_rates.alert_failed", err: errorSummary(error) })
    })
}

/**
 * The international currency's daily prices (docs/24 §3 D1-2): only while
 * the shop sells abroad, after the TCMB's 15:30 bulletin. A failed fetch
 * (network, a bad sheet, a rate that moved too far) keeps the last rate
 * and prices, never zero ones, and the shop is told.
 */
export async function runExchangeRates(container: MedusaContainer, now = new Date()) {
  if (!(await internationalSalesOn(container))) {
    return { ran: false as const }
  }
  const settings = await internationalSettings(container)
  try {
    const { result } = await refreshExchangePricesWorkflow(container).run({
      input: { settings, at: now.toISOString() },
    })
    // A fresh rate may open the market a stale one closed
    forgetStoreMarkets()
    return { ran: true as const, ok: true as const, variants: result.written.variants }
  } catch (error) {
    logger.error({
      event: "exchange_rates.refresh_failed",
      currency: settings.currency,
      err: errorSummary(error),
    })
    await alertFailed(container, settings.currency)
    return { ran: true as const, ok: false as const }
  }
}

export default async function exchangeRates(container: MedusaContainer) {
  await runExchangeRates(container)
}

export const config = {
  name: "exchange-rates",
  // 16:00 Istanbul (UTC+3), weekdays: the TCMB publishes at 15:30, none on weekends
  schedule: "0 13 * * 1-5",
}

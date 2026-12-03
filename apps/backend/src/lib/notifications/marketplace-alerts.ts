import { ISSUE_TRIGGERS } from "../marketplaces/issues"
import type { IssueTrigger } from "../marketplaces/issues"
import { MARKETPLACE_TRIGGER_LABELS } from "../messaging/marketplace-issue-texts"

/** The bell's marketplace alerts (`marketplaces.<trigger>`, standard §3), one per channel, kind and hour. */

const EN_LABELS: Readonly<Record<IssueTrigger, string>> = {
  listing_rejected: "Product rejected",
  listing_needs_document: "A document is asked for a product",
  listing_delisted: "Product taken off sale on the marketplace",
  listing_invalid: "Product not sent: fix it first",
  mapping_incomplete: "Category mapping incomplete",
  stock_price_failed: "Stock or price not sent",
  price_reference_capped: "Price before discount capped to the 10-day lowest",
  order_import_failed: "Order not imported",
  oversold: "Sold out of stock",
  order_cancelled_after_pick: "Order cancelled while being prepared",
  ship_by_approaching: "Ship-by time approaching",
  claim_new: "New return request",
  claim_deadline: "A return claim is about to be accepted by itself",
  fulfillment_push_failed: "Shipment or invoice not sent",
  credentials_invalid: "API key invalid; channel stopped",
  access_forbidden: "Marketplace refuses access; channel stopped",
  webhook_inactive: "Marketplace notifications off",
  rate_limited_long: "Marketplace limiting calls for long",
  import_gap: "A period's orders could not be imported",
  sync_stalled: "Sync stopped",
  question_new: "New customer question",
  question_answer_rejected: "Answer to a question rejected by the marketplace",
  import_failed: "Products not imported or waiting for your choice",
  import_finished: "Product import finished",
}

const textsOf = (labels: Readonly<Record<IssueTrigger, string>>, description: string) =>
  Object.fromEntries(
    ISSUE_TRIGGERS.map((trigger) => [
      `marketplaces.${trigger}`,
      { title: `{{channel}}: ${labels[trigger]}`, description },
    ])
  )

export const MARKETPLACE_ALERTS = {
  tr: textsOf(
    MARKETPLACE_TRIGGER_LABELS,
    "{{count}} kayıt. Satırlar ve pazaryerinin açıklaması Satış kanalları > {{channel}} > Sorunlar sekmesinde."
  ),
  en: textsOf(
    EN_LABELS,
    "{{count}} records. The rows and the marketplace's text are under Sales channels > {{channel}} > Issues."
  ),
}

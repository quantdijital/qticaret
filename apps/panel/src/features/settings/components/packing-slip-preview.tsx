import "@/features/orders/print/print.css"
import { useTranslation } from "react-i18next"
import type { PackingOrder, PackingSlips } from "@/features/orders/api/packing"
import { PackingSlip } from "@/features/orders/print/packing-slip"
import type { PackingSlipSettings } from "@/features/settings/api/sections"
import { previewSlipOf } from "@/features/settings/packing-slip-rules"

const S = "settings.shipping.slip"
const SAMPLE = `${S}.sample`

// A light grey square, as a picture the preview can show without a product
const SAMPLE_PICTURE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect width="4" height="4" fill="silver"/></svg>'
  )

/**
 * The packing slip of a sample order, drawn by the print page's own
 * component with the card's unsaved settings: what the box gets.
 */
export function PackingSlipPreview({
  settings,
  prices,
}: {
  settings: PackingSlipSettings
  prices: boolean
}) {
  const { t } = useTranslation()
  const shop: PackingSlips["shop"] = {
    name: t(`${SAMPLE}.shop`),
    logo_url: null,
    company_title: null,
    address: null,
    email: null,
    phone: null,
  }
  const order: PackingOrder = {
    id: "order_sample",
    display_id: 1001,
    created_at: new Date().toISOString(),
    currency_code: "try",
    locale: "tr",
    email: null,
    shipping_address: {
      name: t(`${SAMPLE}.customer`),
      company: null,
      address_1: t(`${SAMPLE}.street`),
      address_2: null,
      district: t(`${SAMPLE}.district`),
      city: t(`${SAMPLE}.city`),
      postal_code: "34728",
      phone: null,
    },
    payment_method: "card",
    delivery: { name: t(`${SAMPLE}.delivery`), carrier: null },
    tracking_number: null,
    items: [
      {
        id: "line_sample",
        title: t(`${SAMPLE}.product`),
        variant: t(`${SAMPLE}.variant`),
        sku: "URN-001",
        // The preview has no product's picture: a plain square stands in
        thumbnail: SAMPLE_PICTURE,
        quantity: 1,
        ships: true,
        addons: [],
        non_withdrawable: false,
        gift: null,
        unit_price: prices ? "450.00" : null,
        total: prices ? "450.00" : null,
      },
    ],
    notes: [],
    customer_note: t(`${SAMPLE}.note`),
    totals: prices
      ? { items: "450.00", shipping: "0.00", discount: "0.00", total: "450.00" }
      : null,
  }
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-xs text-muted-foreground">{t(`${S}.preview`)}</figcaption>
      <div className="max-h-[520px] overflow-auto rounded-md border bg-muted/50 p-3">
        <div className="print-doc print-preview" inert>
          <PackingSlip
            order={order}
            shop={shop}
            prices={prices}
            notes={false}
            slip={previewSlipOf(settings, t(`${SAMPLE}.host`))}
          />
        </div>
      </div>
    </figure>
  )
}

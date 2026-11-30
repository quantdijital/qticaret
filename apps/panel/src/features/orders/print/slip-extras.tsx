import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { renderSVG } from "uqr"
import type { PackingSlipView } from "@/features/orders/api/packing"
import { code128Bars } from "@/features/orders/print/code128"
import { printableImage } from "@/features/orders/print/print-image"

const P = "orders.print"

// A module of the barcode on paper: 0.33 mm, read by any hand scanner from an A4 print
const MODULE_MM = 0.33
const BAR_HEIGHT_MM = 10

/**
 * A line's small picture: loaded only over `https:` and with no referrer, so
 * printing tells the picture's host nothing of the panel's address.
 */
export function SlipThumb({ url }: { url: string | null | undefined }) {
  const src = printableImage(url)
  return src ? <img className="print-thumb" src={src} alt="" referrerPolicy="no-referrer" /> : null
}

/** The order number as a Code 128 barcode, drawn as bars (never markup from a string). */
export function SlipBarcode({ value }: { value: string }) {
  const { t } = useTranslation()
  const { modules, bars } = code128Bars(value)
  const height = Math.round(BAR_HEIGHT_MM / MODULE_MM)
  return (
    <svg
      className="print-barcode"
      role="img"
      aria-label={t(`${P}.barcodeOf`, { number: value })}
      viewBox={`0 0 ${String(modules)} ${String(height)}`}
      width={`${(modules * MODULE_MM).toFixed(2)}mm`}
      height={`${String(BAR_HEIGHT_MM)}mm`}
      shapeRendering="crispEdges"
    >
      {bars.map((bar) => (
        <rect key={bar.x} x={bar.x} y={0} width={bar.width} height={height} fill="currentColor" />
      ))}
    </svg>
  )
}

/** The thank-you note in the language the order was placed in; the Turkish one otherwise. */
const thanksOf = (slip: PackingSlipView, locale: string | undefined): string =>
  locale === "en" && slip.thanks_en !== "" ? slip.thanks_en : slip.thanks_tr

/** The return page's QR code, an image of the address (uqr, as the authenticator link's). */
function ReturnQr({ url }: { url: string }) {
  const { t } = useTranslation()
  const image = useMemo(
    () => `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url, { border: 1 }))}`,
    [url]
  )
  return <img className="print-qr" src={image} alt={t(`${P}.returnQr`)} />
}

/**
 * The slip's foot, from the shop's settings: the thank-you note, the
 * next-order line, and how to return (the page and its QR code). Texts
 * are printed as text. Nothing when none is set.
 */
export function SlipFoot({ slip, locale }: { slip: PackingSlipView; locale?: string | undefined }) {
  const { t } = useTranslation()
  const thanks = thanksOf(slip, locale)
  if (thanks === "" && slip.coupon === "" && !slip.return_url) {
    return null
  }
  return (
    <footer className="print-foot">
      <div className="print-foot-text">
        {thanks !== "" ? <p className="print-thanks">{thanks}</p> : null}
        {slip.coupon !== "" ? <p className="print-coupon">{slip.coupon}</p> : null}
        {slip.return_url ? (
          <div className="print-return">
            <h2>{t(`${P}.returnTitle`)}</h2>
            <p>{t(`${P}.returnHint`)}</p>
            <p className="print-url">{slip.return_url}</p>
          </div>
        ) : null}
      </div>
      {slip.return_url ? <ReturnQr url={slip.return_url} /> : null}
    </footer>
  )
}

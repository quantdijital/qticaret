import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { currentWholesale } from "@/lib/account/wholesale"
import { checkoutCart } from "@/lib/checkout/cart"
import { sessionCurrent } from "@/lib/checkout/pay"
import { paymentFrame } from "@/lib/checkout/payment-cookie"
import { t } from "@/lib/i18n"
import { robotsOnly } from "@/lib/seo/metadata"
import { summaryOf } from "@/lib/views/checkout"
import { linePicturesOf, productPathsOf } from "@/lib/views/line-paths"
import { theme } from "@/theme"
import { pathTo } from "@qticaret/ui/routes"

export const metadata: Metadata = robotsOnly("noindex,nofollow", t("checkout.card_title"))

/**
 * `/odeme/kart` (D7): PayTR's card form framed on the shop. The form's
 * address comes from the checkout's own cookie (allowed origins only);
 * without one, or once the cart is ordered, back to checkout. A form whose
 * session no longer charges the cart's total (a code applied or taken off,
 * a quantity changed since) is never framed: back to the payment step,
 * which starts a session for the total now.
 */
export default async function CardPage() {
  const cart = await checkoutCart()
  const frame = cart ? await paymentFrame(cart.id) : null
  if (!frame || !cart) {
    redirect(pathTo("checkout"))
  }
  const [current, paths, pictures, wholesale] = await Promise.all([
    sessionCurrent(cart.id, frame.session),
    productPathsOf(cart.items),
    linePicturesOf(cart.items),
    // A wholesaler's basket is without KDV, the KDV a line of its own (ADR-0068 §5)
    currentWholesale(),
  ])
  if (!current) {
    redirect(`${pathTo("checkout")}?hata=payments.cart_changed`)
  }
  return (
    <theme.PaymentFramePage
      t={t}
      view={{
        frameUrl: frame.url,
        summary: summaryOf(cart, t, paths, pictures, wholesale.active && wholesale.vatExclusive),
        backPath: pathTo("checkout"),
      }}
    />
  )
}

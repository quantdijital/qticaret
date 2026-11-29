import { breakOut, framed, seeOther } from "@/lib/checkout/return"
import { requestT } from "@/lib/i18n/request"
import { routeTo } from "@qticaret/ui/routes"
import { localeOf } from "@qticaret/ui/lib/locale"

/** `/odeme/sonuc/hata` (D7): the card was refused; the cart stays open to try again. */
async function answer(request: Request): Promise<Response> {
  const t = await requestT()
  if (framed(request)) {
    return breakOut(request, t("checkout.result_continue"))
  }
  return Promise.resolve(seeOther(`${routeTo("checkoutStatus", localeOf(t))}?d=hata`))
}

export const GET = answer
export const POST = answer

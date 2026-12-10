import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { MessageLocale } from "../../../lib/errors/messages"
import { userOfSummaryToken } from "../../../lib/messaging/summary/token"
import { brandOf } from "../../../workflows/messaging/brand"
import { summaryOffByLinkWorkflow } from "../../../workflows/messaging/summary/prefs"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { localeOf } from "../../../lib/messaging/summary/recipients"
import { confirmForm, simplePage } from "../../http/simple-page"

const tokenOf = (req: MedusaRequest): string => {
  const value = req.query["t"]
  return typeof value === "string" ? value : ""
}

const PAGES: Readonly<
  Record<
    MessageLocale,
    { invalid: [string, string]; ask: [string, string, string]; done: [string, string] }
  >
> = {
  tr: {
    invalid: ["Bağlantı geçersiz", "Bu bağlantı tanınmadı."],
    ask: [
      "Özet e-postasını kapatın",
      "Bu adrese bundan sonra günlük ve haftalık özet gönderilmez. Panelde Hesabım'dan yeniden açabilirsiniz.",
      "Özeti kapat",
    ],
    done: ["Özet kapatıldı", "Bu adrese artık özet e-postası gönderilmeyecek."],
  },
  en: {
    invalid: ["Link not valid", "This link was not recognised."],
    ask: [
      "Turn off the summary e-mail",
      "No more daily or weekly summaries will go to this address. You can turn it back on from My account in the panel.",
      "Turn it off",
    ],
    done: ["Summary turned off", "No more summary e-mails will go to this address."],
  },
}

/** The page's language: the member's summary language once the link is ours, else Turkish. */
async function localeFor(req: MedusaRequest, token: string): Promise<MessageLocale> {
  const userId = userOfSummaryToken(token)
  if (!userId) {
    return "tr"
  }
  const prefs = await req.scope
    .resolve<MessagingModuleService>(MESSAGING_MODULE)
    .summaryPrefsOf([userId])
  return localeOf(prefs.get(userId))
}

const paragraph = (text: string) => `<p>${text}</p>`

/**
 * GET /summary-email/off?t=… (the summary e-mail's "Bu özeti kapat"): asks
 * to confirm, so a mail scanner opening the link turns nothing off. The
 * link reaches this one switch of one member and shows nothing of them.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { shopName: shop } = await brandOf(req.scope)
  const token = tokenOf(req)
  const page = PAGES[await localeFor(req, token)]
  if (!userOfSummaryToken(token)) {
    simplePage(res, 400, { shop, title: page.invalid[0], body: paragraph(page.invalid[1]) })
    return
  }
  simplePage(res, 200, {
    shop,
    title: page.ask[0],
    body: paragraph(page.ask[1]) + confirmForm(token, page.ask[2]),
  })
}

/** POST /summary-email/off?t=…: that member's summary off; again changes nothing. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { shopName: shop } = await brandOf(req.scope)
  const token = tokenOf(req)
  const page = PAGES[await localeFor(req, token)]
  const { result } = await summaryOffByLinkWorkflow(req.scope).run({ input: { token } })
  if (!result) {
    simplePage(res, 400, { shop, title: page.invalid[0], body: paragraph(page.invalid[1]) })
    return
  }
  simplePage(res, 200, { shop, title: page.done[0], body: paragraph(page.done[1]) })
}

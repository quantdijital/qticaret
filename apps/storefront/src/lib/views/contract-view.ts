import type { ContractView, Translate } from "@qticaret/ui"
import { ROUTE_DEFAULT_LOCALE } from "@qticaret/ui/routes"
import type { Contract } from "@/lib/checkout/options"
import { legalPath } from "./legal-pages"

/**
 * A contract as the payment step shows it. Turkish: as the backend gave
 * it, nothing more. Asked in another language (docs/24 E1): its language
 * goes back with the consent, and an English text links its Turkish one
 * (the text the law asks for, given to the shopper beside it).
 */
export function contractViewOf(contract: Contract, t: Translate): ContractView {
  const view: ContractView = {
    kind: contract.kind,
    version: contract.version,
    title: contract.title,
    html: contract.html,
  }
  if (contract.locale) {
    view.locale = contract.locale
    // The words shown: an English text replaced since is refused, not accepted unseen
    if (contract.body_hash) {
      view.body_hash = contract.body_hash
    }
  }
  if (contract.source) {
    view.source = {
      label: t("legal.turkish_text", { title: contract.source.title }),
      path: legalPath(contract.kind, ROUTE_DEFAULT_LOCALE),
    }
  }
  return view
}

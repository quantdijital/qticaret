import { randomUUID } from "node:crypto"
import type { AssistantLocale } from "../assistant/tools/types"
import type { LoopProgress } from "../assistant/loop"

/**
 * A chat turn's live steps (adr/0093 Ek 2026-12-03): the loop says when
 * it asks the model and when it runs a tool; the streaming route turns
 * that into a label from the closed map below and sends it to the person
 * who asked. In this process only: a listener is keyed by an id the
 * route makes (a random UUID, never sent by the client) and removed when
 * the request ends. Nothing is kept, nothing goes through Redis, and an
 * event carries a tool's id alone: never the person's words, the
 * model's or a tool's arguments. A step with no listener (the plain
 * route, another process) is dropped.
 */

export type ChatStep = LoopProgress

type Listener = (step: ChatStep) => void

const listeners = new Map<string, Listener>()

/** A fresh, unguessable id for one request's steps. */
export const newProgressId = (): string => randomUUID()

/** Listens to one turn's steps; the returned function stops it (call it in `finally`). */
export function listenProgress(id: string, listener: Listener): () => void {
  listeners.set(id, listener)
  return () => {
    if (listeners.get(id) === listener) {
      listeners.delete(id)
    }
  }
}

/** Tells the turn's listener, if there is one; a listener's failure never reaches the turn. */
export function emitProgress(id: string | null | undefined, step: ChatStep): void {
  if (id === null || id === undefined) {
    return
  }
  try {
    listeners.get(id)?.(step)
  } catch {
    // The stream is the listener's business; the turn goes on
  }
}

/** How many turns are listened to now (tests: none is left behind). */
export const progressListenerCount = (): number => listeners.size

type Words = Readonly<Record<AssistantLocale, string>>

interface ToolWords {
  /** While it runs. */
  doing: Words
  /** Done, as the list of finished steps shows it; left out, the step is not listed. */
  done?: Words
}

const READ = (tr: string, en: string): ToolWords => ({
  doing: { tr: `${tr} okunuyor…`, en: `Reading ${en}…` },
  done: { tr: `${tr} okundu`, en: `Read ${en}` },
})

/** The words of each tool's step: a closed map; a tool not in it gets the generic words. */
const TOOL_WORDS: Readonly<Record<string, ToolWords>> = {
  sales_report: READ("Satış raporu", "the sales report"),
  customers_report: READ("Müşteri raporu", "the customers report"),
  finance_report: READ("Finans raporu", "the finance report"),
  stock_report: READ("Stok raporu", "the stock report"),
  search_terms_report: READ("Arama raporu", "the search report"),
  pending_tasks: READ("Bekleyen işler", "the pending tasks"),
  catalog_health: READ("Katalog sağlığı", "the catalog health"),
  stock_list: READ("Stok listesi", "the stock list"),
  recent_orders: READ("Son siparişler", "the recent orders"),
  returns_report: READ("İade talepleri", "the return requests"),
  abandoned_carts_report: READ("Terk edilen sepetler", "the abandoned carts"),
  reviews_summary: READ("Yorumlar ve sorular", "the reviews and questions"),
  promotions_list: READ("İndirimler", "the discounts"),
  shipping_delays: READ("Kargo durumu", "the shipping status"),
  orders_by_province: READ("İllere göre siparişler", "the orders by province"),
  marketplace_status: READ("Pazaryeri durumu", "the marketplace status"),
  seo_summary: READ("SEO özeti", "the SEO summary"),
  show_chart: {
    doing: { tr: "Grafik hazırlanıyor…", en: "Preparing a chart…" },
    done: { tr: "Grafik hazırlandı", en: "Chart prepared" },
  },
  show_table: {
    doing: { tr: "Tablo hazırlanıyor…", en: "Preparing a table…" },
    done: { tr: "Tablo hazırlandı", en: "Table prepared" },
  },
  find_screen: {
    doing: { tr: "Panel ekranı aranıyor…", en: "Finding the panel screen…" },
    done: { tr: "Panel ekranı bulundu", en: "Panel screen found" },
  },
  explain_screen: {
    doing: { tr: "Panel ekranı okunuyor…", en: "Reading the panel screen…" },
    done: { tr: "Panel ekranı okundu", en: "Panel screen read" },
  },
  suggest_followups: {
    doing: { tr: "Sonraki sorular hazırlanıyor…", en: "Preparing follow-up questions…" },
  },
  // adr/0093 Ek 2026-12-04: a card is prepared, nothing changed
  propose_action: {
    doing: { tr: "İşlem hazırlanıyor…", en: "Preparing the change…" },
    done: { tr: "İşlem hazırlandı", en: "Change prepared" },
  },
  find_products: {
    doing: { tr: "Ürünler aranıyor…", en: "Finding products…" },
    done: { tr: "Ürünler bulundu", en: "Products found" },
  },
  find_order: {
    doing: { tr: "Sipariş aranıyor…", en: "Finding the order…" },
    done: { tr: "Sipariş bulundu", en: "Order found" },
  },
}

const OTHER_TOOL: ToolWords = {
  doing: { tr: "Veri okunuyor…", en: "Reading data…" },
}

const THINKING: Words = { tr: "Düşünüyor…", en: "Thinking…" }

/** A step as the stream sends it: the kind, the tool's id and the server's own words. */
export interface ChatStepEvent {
  kind: "thinking" | "tool"
  tool?: string
  label: string
  /** The finished step's words; only a tool's that is worth listing. */
  done?: string
}

export function stepEvent(step: ChatStep, locale: AssistantLocale): ChatStepEvent {
  if (step.kind === "thinking") {
    return { kind: "thinking", label: THINKING[locale] }
  }
  const known = Object.hasOwn(TOOL_WORDS, step.tool)
  const words = known ? (TOOL_WORDS[step.tool] ?? OTHER_TOOL) : OTHER_TOOL
  return {
    kind: "tool",
    // An id the map does not hold is not echoed: the model may have made it up
    ...(known ? { tool: step.tool } : {}),
    label: words.doing[locale],
    ...(words.done === undefined ? {} : { done: words.done[locale] }),
  }
}

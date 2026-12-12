import { useQuery } from "@tanstack/react-query"
import {
  ChartNoAxesCombined,
  CreditCard,
  FilePen,
  MessageSquare,
  PackageMinus,
  Sparkles,
  Trophy,
  Truck,
  Undo2,
  Users,
  Wallet,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { tasksQuery } from "@/features/dashboard/api/tasks"

/** A way into a new chat: what it says on the card, and the question a click asks. */
export interface StartCard {
  key: string
  Icon: LucideIcon
  title: string
  question: string
}

const EXAMPLE_ICONS: Readonly<Record<string, LucideIcon>> = {
  sales: ChartNoAxesCombined,
  top: Trophy,
  stock: PackageMinus,
  payments: CreditCard,
  returns: Undo2,
  customers: Users,
}

/** Cards a new chat starts from. */
export const START_CARDS = 4

/**
 * The shop's real state first (orders to ship, products running low,
 * payments awaited, drafts: the dashboard's own counts), then this
 * week's insight questions, then the plain examples: four in all.
 */
export function useStartCards(
  insightQuestions: readonly string[],
  examples: readonly string[]
): StartCard[] {
  const { t } = useTranslation()
  const tasks = useQuery({ ...tasksQuery(), retry: false }).data
  const counted = (
    key: string,
    count: number | undefined,
    Icon: LucideIcon,
    question: string
  ): StartCard[] =>
    count !== undefined && count > 0
      ? [
          {
            key,
            Icon,
            title: t(`ai.chat.shop.${key}`, { count, formatted: formatCount(count) }),
            question: t(question),
          },
        ]
      : []
  const cards = [
    ...counted("toShip", tasks?.to_ship, Truck, "ai.chat.shop.toShipAsk"),
    ...counted("lowStock", tasks?.low_stock, PackageMinus, "ai.chat.shop.lowStockAsk"),
    ...counted("awaiting", tasks?.awaiting_payment, Wallet, "ai.chat.shop.awaitingAsk"),
    ...counted("drafts", tasks?.draft_products, FilePen, "ai.chat.shop.draftsAsk"),
    ...insightQuestions.map((key) => ({
      key: `insight-${key}`,
      Icon: Sparkles,
      title: t("ai.chat.shop.insight"),
      question: t(`ai.chat.asks.${key}`),
    })),
    ...examples.map((which) => ({
      key: `example-${which}`,
      Icon: EXAMPLE_ICONS[which] ?? MessageSquare,
      title: t(`ai.chat.examples.${which}`),
      question: t(`ai.chat.examples.${which}`),
    })),
  ]
  return cards.slice(0, START_CARDS)
}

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

/** A way into a new chat: a short label on a chip, and the question a click asks. */
export interface StartChip {
  key: string
  Icon: LucideIcon
  label: string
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

/** Chips a new chat offers, at most. */
export const START_CHIPS = 4

/**
 * The shop's real state first (orders to ship, products running low,
 * payments awaited, drafts: the dashboard's own counts), then this
 * week's insight questions, then the plain examples: four in all, each
 * a few words ("12 sipariş kargo bekliyor") that ask the whole question.
 */
export function useStartChips(
  insightQuestions: readonly string[],
  examples: readonly string[]
): StartChip[] {
  const { t } = useTranslation()
  const tasks = useQuery({ ...tasksQuery(), retry: false }).data
  const counted = (key: string, count: number | undefined, Icon: LucideIcon): StartChip[] =>
    count !== undefined && count > 0
      ? [
          {
            key,
            Icon,
            label: t(`ai.chat.chips.${key}`, { count, formatted: formatCount(count) }),
            question: t(`ai.chat.shop.${key}Ask`),
          },
        ]
      : []
  const chips = [
    ...counted("toShip", tasks?.to_ship, Truck),
    ...counted("lowStock", tasks?.low_stock, PackageMinus),
    ...counted("awaiting", tasks?.awaiting_payment, Wallet),
    ...counted("drafts", tasks?.draft_products, FilePen),
    ...insightQuestions.map((key) => ({
      key: `insight-${key}`,
      Icon: Sparkles,
      label: t("ai.chat.chips.insight"),
      question: t(`ai.chat.asks.${key}`),
    })),
    ...examples.map((which) => ({
      key: `example-${which}`,
      Icon: EXAMPLE_ICONS[which] ?? MessageSquare,
      label: t(`ai.chat.chips.${which}`),
      question: t(`ai.chat.examples.${which}`),
    })),
  ]
  return chips.slice(0, START_CHIPS)
}

const BACK_VOWELS = "aıou"
// "Fıstıkçı şahap": after these the suffix hardens (Bıçak'ta, Kitap'ta)
const HARD = "fstkçşhp"

/**
 * A shop's name with Turkish's "-da/-de/-ta/-te" after an apostrophe
 * ("Atölye Bıçak'ta", "My L'arte'de"), by the last vowel and the last
 * letter; a name with no vowel to go by is left without it (null).
 */
export function inShop(name: string): string | null {
  const letters = name.trim().toLocaleLowerCase("tr-TR")
  // The last vowel: no other after it to the end
  const vowel = /[aıoueiöü](?=[^aıoueiöü]*$)/u.exec(letters)?.[0]
  const end = letters.at(-1)
  if (vowel === undefined || end === undefined || !/\p{L}/u.test(end)) {
    return null
  }
  const consonant = HARD.includes(end) ? "t" : "d"
  return `${name.trim()}'${consonant}${BACK_VOWELS.includes(vowel) ? "a" : "e"}`
}

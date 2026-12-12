import { Link } from "@tanstack/react-router"
import {
  ArrowLeft,
  CreditCard,
  Import,
  Megaphone,
  MessageSquare,
  Package,
  ReceiptText,
  Sparkles,
  Store,
  Truck,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { useMobileBar } from "@qticaret/admin-ui/hooks/use-mobile-bar"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import type { ExtensionCategory } from "../registry"
import type { ExtensionView } from "../state"
import { useLineText } from "../text"
import { ExtensionMark } from "./extension-mark"
import { ExtensionStatusLine } from "./extension-status"

const P = "extensions.page"

/** The tile of an entry with no brand mark of its own: its category's sign. */
const CATEGORY_ICON: Record<ExtensionCategory, LucideIcon> = {
  payments: CreditCard,
  shipping: Truck,
  invoicing: ReceiptText,
  marketplaces: Store,
  marketing: Megaphone,
  messaging: MessageSquare,
  ai: Sparkles,
  catalog: Package,
  migration: Import,
}

/** The 48px square on the head's left: the brand's mark contained in it, else the category's sign. */
function Tile({ view }: { view: ExtensionView }) {
  const { entry } = view
  if (entry.mark) {
    return <ExtensionMark mark={entry.mark} size="head" />
  }
  const Icon = CATEGORY_ICON[entry.category]
  return (
    <span
      aria-hidden="true"
      className="grid size-12 shrink-0 place-items-center rounded-md bg-muted/60 ring-1 ring-border"
    >
      <Icon className="size-5 text-muted-foreground" />
    </span>
  )
}

/**
 * The one muted line under the name: category, maker, then the reading's
 * own facts ("Ödeme · PayTR · Canlı · Doğrulandı 11.12.2026 14:02").
 */
function useMetaLine(view: ExtensionView): string {
  const { t } = useTranslation()
  const text = useLineText()
  const { entry, reading } = view
  const maker = t(`extensions.about.${entry.id}.by`, { defaultValue: t(`${P}.builtIn`) })
  const facts = (reading?.strip ?? [])
    .filter((fact) => fact.label !== "state")
    .map((fact) =>
      fact.label === "mode"
        ? text(fact.value)
        : `${t(`extensions.facts.${fact.label}`)} ${text(fact.value)}`
    )
  return [t(`extensions.categories.${entry.category}`), maker, ...facts].join(" · ")
}

/**
 * The page's head as one piece: a small back link over a row of the tile,
 * the name with its state beside it, one sentence of what it is and the
 * meta line, and the primary action at the row's end. On a phone the top
 * bar holds the name, back and action; the tile and lines stay here.
 */
export function ExtensionHeader({
  view,
  name,
  action,
}: {
  view: ExtensionView
  name: string
  action: ReactNode
}) {
  const { t } = useTranslation()
  useDocumentTitle(name)
  const mobile = useIsMobile()
  const bar = useMobileBar()
  const phone = mobile && bar.host
  const meta = useMetaLine(view)
  const back = { to: "/extensions", label: t("extensions.title") }
  const status =
    view.status === "tool" ? null : (
      <ExtensionStatusLine status={view.status} live={view.reading?.live} />
    )
  const lines = (
    <>
      <p className="text-sm text-foreground/80">{t(`extensions.items.${view.entry.id}.text`)}</p>
      <p className="text-[13px] text-muted-foreground tabular-nums">{meta}</p>
    </>
  )

  if (phone) {
    return (
      <>
        <PageHeader title={name} back={back} action={action} />
        <div className="flex items-center gap-3.5">
          <Tile view={view} />
          <div className="flex min-w-0 flex-col gap-1">
            {status}
            {lines}
          </div>
        </div>
      </>
    )
  }
  return (
    <header data-slot="page-header" className="flex flex-col gap-4">
      <Link
        to={back.to}
        className="inline-flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        {back.label}
      </Link>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Tile view={view} />
        <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl leading-8 font-semibold tracking-[-0.02em]">{name}</h1>
            {status}
          </div>
          {lines}
        </div>
        {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
      </div>
    </header>
  )
}

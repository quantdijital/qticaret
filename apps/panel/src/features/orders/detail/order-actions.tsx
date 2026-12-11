import {
  Ban,
  CircleDollarSign,
  Ellipsis,
  EllipsisVertical,
  Loader2,
  PackageCheck,
  PackageOpen,
  Pencil,
  Printer,
  ShieldAlert,
  Truck,
  Undo2,
} from "lucide-react"
import type { LucideIcon } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useState } from "react"
import { createPortal } from "react-dom"
import { useMobileBar } from "@qticaret/admin-ui/hooks/use-mobile-bar"
import { ActionBar } from "@qticaret/admin-ui/patterns/action-bar"
import { ActionSheet } from "@qticaret/admin-ui/patterns/action-sheet"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { hasMenu } from "./order-action-rules"
import { OrderActionDialogs } from "./order-action-dialogs"
import { useOrderActions } from "./use-order-actions"
import type { OrderActionsInput, OrderActionsModel, OrderDialog } from "./use-order-actions"

interface MenuEntry {
  key: string
  icon: LucideIcon
  label: string
  run: () => void
  destructive?: boolean
}

/** The menu's entries in their order: changes first, money, then the return, a dispute and the cancel. */
function menuEntries(model: OrderActionsModel, t: (key: string) => string): MenuEntry[] {
  const { rules, setDialog } = model
  const open = (dialog: OrderDialog) => () => {
    setDialog(dialog)
  }
  const entries: (MenuEntry | false)[] = [
    rules.edit && { key: "edit", icon: Pencil, label: t("orders.actions.edit"), run: open("edit") },
    rules.capture && {
      key: "capture",
      icon: CircleDollarSign,
      label: t("orders.actions.capture"),
      run: open("capture"),
    },
    rules.refund && {
      key: "refund",
      icon: Undo2,
      label: t("orders.actions.refund"),
      run: open("refund"),
    },
    rules.openReturn && {
      key: "return",
      icon: PackageOpen,
      label: t("orders.returns.open.button"),
      run: open("return"),
    },
    rules.chargeback && {
      key: "chargeback",
      icon: ShieldAlert,
      label: t("orders.actions.chargeback"),
      run: open("chargeback"),
    },
    rules.cancel && {
      key: "cancel",
      icon: Ban,
      label: t("orders.actions.cancel"),
      run: open("cancel"),
      destructive: true,
    },
  ]
  return entries.filter((entry): entry is MenuEntry => entry !== false)
}

/** The next step's button: ship, else mark delivered; none when neither is due. */
function NextStepButton({ model, className }: { model: OrderActionsModel; className?: string }) {
  const { t } = useTranslation()
  const { rules, deliver, setDialog } = model
  if (rules.next === "ship") {
    return (
      <Button
        className={className}
        onClick={() => {
          setDialog("ship")
        }}
      >
        <Truck />
        {t("orders.actions.ship")}
      </Button>
    )
  }
  if (rules.next === "deliver") {
    return (
      <Button
        className={className}
        disabled={deliver.isPending}
        onClick={() => {
          setDialog("deliver")
        }}
      >
        {deliver.isPending ? <Loader2 className="animate-spin" /> : <PackageCheck />}
        {t("orders.actions.deliver")}
      </Button>
    )
  }
  return null
}

function MenuItems({ entries, roomy }: { entries: MenuEntry[]; roomy?: boolean }) {
  return entries.map(({ key, icon: Icon, label, run, destructive }) => (
    <DropdownMenuItem
      key={key}
      // A finger's room on the phone (docs/18 §9: 44 px)
      className={cn(roomy && "min-h-11")}
      {...(destructive ? { variant: "destructive" as const } : {})}
      onSelect={run}
    >
      <Icon />
      {label}
    </DropdownMenuItem>
  ))
}

/**
 * The next step for the order as the page's main button (ship, then mark
 * delivered); taking the payment, giving money back and canceling sit in
 * the menu, each behind a question (docs/06 §6).
 *
 * `bar`: on a phone the next step stands wide in a bar held to the bottom
 * of the screen (adr/0094 §8, prototype 03) with printing the slip
 * (`onPrint`) as a square beside it; the rest is "…" in the top bar, an
 * action sheet. The same actions under the same rules as the header's.
 */
export function OrderActions({
  placement = "header",
  onPrint,
  ...input
}: OrderActionsInput & { placement?: "header" | "bar"; onPrint?: () => void }) {
  const { t } = useTranslation()
  const model = useOrderActions(input)
  const entries = menuEntries(model, t)
  const dialogs = <OrderActionDialogs model={model} />

  if (placement === "header") {
    return (
      <>
        <NextStepButton model={model} />
        {hasMenu(model.rules) ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label={t("orders.actions.more")}>
                <EllipsisVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <MenuItems entries={entries} />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {dialogs}
      </>
    )
  }

  const printLabel = t("orders.print.button")
  const next = model.rules.next !== null
  return (
    <>
      {/* Held to the screen's foot over the home indicator, in place of the tab bar
          (prototype 03): the slip as a square beside the next step, the slip alone when none is due */}
      <ActionBar data-testid="order-action-bar">
        {/* The rest behind "…" in the top bar (here when there is none), as an action sheet */}
        <OrderMoreSheet entries={entries} />
        {onPrint ? (
          <Button
            variant="outline"
            size={next ? "icon" : "default"}
            aria-label={printLabel}
            title={printLabel}
            className={cn(!next && "min-w-0 flex-1")}
            onClick={onPrint}
          >
            <Printer />
            {next ? null : printLabel}
          </Button>
        ) : null}
        <NextStepButton model={model} className="min-w-0 flex-1" />
      </ActionBar>
      {dialogs}
    </>
  )
}

/**
 * The order's further actions on a phone: "…" in the top bar (in the
 * action bar while no top bar is mounted), a sheet of rows from the bottom.
 */
function OrderMoreSheet({ entries }: { entries: MenuEntry[] }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const bar = useMobileBar()
  if (entries.length === 0) {
    return null
  }
  const more = t("orders.actions.more")
  const top = bar.trailing
  const trigger = (
    <Button
      type="button"
      variant={top ? "ghost" : "outline"}
      size="icon"
      aria-label={more}
      title={more}
      className={cn(top && "size-11 rounded-full")}
      onClick={() => {
        setOpen(true)
      }}
    >
      <Ellipsis className="size-[22px]" />
    </Button>
  )
  return (
    <>
      {top ? createPortal(trigger, top) : trigger}
      <ActionSheet open={open} onOpenChange={setOpen} title={more}>
        {entries.map(({ key, icon: Icon, label, run, destructive }) => (
          <Button
            key={key}
            type="button"
            variant="secondary"
            className={cn(destructive && "text-destructive-text")}
            onClick={() => {
              setOpen(false)
              run()
            }}
          >
            <Icon />
            {label}
          </Button>
        ))}
      </ActionSheet>
    </>
  )
}

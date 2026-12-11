import {
  Ban,
  CircleDollarSign,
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
 * `bar`: on a phone the same actions stand in a bar held to the bottom of
 * the screen, over the home indicator (adr/0094 §8): the next step wide,
 * "Diğer" beside it with the rest and printing the slip (`onPrint`).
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

  const print: MenuEntry[] = onPrint
    ? [{ key: "print", icon: Printer, label: t("orders.print.button"), run: onPrint }]
    : []
  const all = [...print, ...entries]
  return (
    <>
      {/* The page's last child, held to the screen's bottom while the page scrolls under it */}
      <div
        data-testid="order-action-bar"
        className="sticky bottom-0 z-20 -mx-[var(--page-padding)] -mb-6 flex items-center gap-2 border-t bg-card/95 px-[var(--page-padding)] pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
      >
        <NextStepButton model={model} className="h-11 min-w-0 flex-1" />
        {all.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                aria-label={t("orders.actions.more")}
                className={cn("h-11", model.rules.next === null && "flex-1")}
              >
                <EllipsisVertical />
                {t("orders.actions.moreShort")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" className="min-w-56">
              <MenuItems entries={all} roomy />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {dialogs}
    </>
  )
}

import { Link } from "@tanstack/react-router"
import { Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatDate } from "@qticaret/admin-ui/lib/format"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { EmptyState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@qticaret/admin-ui/ui/table"
import { useEraseMarketplaceBuyer } from "@/features/customers/api/marketplace-buyers"
import type { FoundBuyerOrder } from "@/features/customers/api/marketplace-buyers"
import { CHANNEL_NAMES, isMarketplaceChannel } from "@/features/marketplaces/channels"
import { errorText } from "@/lib/errors"
import { isReauthCancelled } from "@/lib/reauth"

const R = "customers.marketplaceBuyers"

/** The marketplace's own name ("Trendyol"), not its key; an unknown channel as it came. */
const channelName = (channel: string) =>
  isMarketplaceChannel(channel) ? CHANNEL_NAMES[channel] : channel

const orderLabel = (row: FoundBuyerOrder) =>
  row.display_id === null ? row.order_id : `#${String(row.display_id)}`

/**
 * What the search found (D6): each order with its marketplace number and
 * the name masked. Nothing is ticked at first; the orders ticked are
 * erased after a confirmation naming each, proved again. An erased order
 * shows as such and cannot be ticked.
 */
export function MarketplaceBuyerResults({
  rows,
  onErased,
}: {
  rows: FoundBuyerOrder[]
  onErased: () => void
}) {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  const [confirming, setConfirming] = useState(false)
  const erase = useEraseMarketplaceBuyer()
  if (rows.length === 0) {
    return <EmptyState text={t(`${R}.noneFound`)} />
  }
  const chosen = rows.filter((row) => picked.has(row.order_id))
  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked)
    if (on) {
      next.add(id)
    } else {
      next.delete(id)
    }
    setPicked(next)
  }
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card shadow-card">
      <div className="flex flex-wrap items-center gap-2 px-5 pt-4">
        <p className="mr-auto text-sm text-muted-foreground">
          {t(`${R}.found`, { count: rows.length })}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive-text"
          disabled={chosen.length === 0 || chosen.length > 20 || erase.isPending}
          onClick={() => {
            setConfirming(true)
          }}
        >
          <Trash2 />
          {t(`${R}.erase`)}
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <span className="sr-only">{t(`${R}.pick`)}</span>
            </TableHead>
            <TableHead>{t(`${R}.columns.order`)}</TableHead>
            <TableHead>{t(`${R}.columns.remote`)}</TableHead>
            <TableHead>{t(`${R}.columns.name`)}</TableHead>
            <TableHead>{t(`${R}.columns.date`)}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.order_id}>
              <TableCell>
                <Checkbox
                  checked={picked.has(row.order_id)}
                  disabled={row.erased}
                  aria-label={t(`${R}.pickOne`, { order: orderLabel(row) })}
                  onCheckedChange={(state) => {
                    toggle(row.order_id, state === true)
                  }}
                />
              </TableCell>
              <TableCell>
                <Link
                  to="/orders/$id"
                  params={{ id: row.order_id }}
                  className="font-medium hover:underline"
                >
                  {orderLabel(row)}
                </Link>
              </TableCell>
              <TableCell>
                <span className="block">{row.remote_order_number}</span>
                <span className="block text-xs text-muted-foreground">
                  {channelName(row.channel)}
                </span>
              </TableCell>
              <TableCell>
                {row.erased ? (
                  <span className="text-muted-foreground">{t(`${R}.erasedRow`)}</span>
                ) : (
                  (row.name_hint ?? "—")
                )}
              </TableCell>
              <TableCell className="text-muted-foreground">
                {row.created_at ? formatDate(row.created_at) : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t(`${R}.eraseTitle`, { count: chosen.length })}
        description={t(`${R}.eraseText`)}
        confirmLabel={t(`${R}.eraseConfirm`)}
        destructive
        onConfirm={() => {
          erase.mutate(
            chosen.map((row) => row.order_id),
            {
              onSuccess: (answer) => {
                toast.success(t(`${R}.erased`, { count: answer.erased.orders }))
                onErased()
              },
              onError: (failure) => {
                if (!isReauthCancelled(failure)) {
                  toast.error(errorText(t, failure))
                }
              },
            }
          )
        }}
      >
        <ul
          aria-label={t(`${R}.eraseList`)}
          data-scroll-area="y"
          className="max-h-56 overflow-x-hidden overflow-y-auto rounded-md border text-sm"
        >
          {chosen.map((row) => (
            <li key={row.order_id} className="border-b px-3 py-2 last:border-b-0">
              <span className="block font-medium">{orderLabel(row)}</span>
              <span className="block text-xs text-muted-foreground">
                {channelName(row.channel)} · {row.remote_order_number}
              </span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </section>
  )
}

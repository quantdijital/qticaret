import { useQueryClient } from "@tanstack/react-query"
import { EllipsisVertical } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import {
  returnLinesQuery,
  useApproveReturn,
  useRetryRefund,
  useReturnLabel,
} from "@/features/orders/api/returns"
import type { ReturnRequest } from "@/features/orders/api/returns"
import { allRefused } from "@/features/orders/return-facts"
import { giftLineIds, isGiftRequest, requestCancellable } from "@/features/orders/return-rules"
import { errorText } from "@/lib/errors"
import { prepareTab, showFile } from "@/lib/open-tab"

const R = "orders.returns"

/**
 * The dialog a request's action opens; `gift`: a gift card withdrawal's
 * approval; `cancel`: an approval taken back.
 */
export type Open = {
  kind: "reject" | "receive" | "exchange" | "gift" | "cancel"
  request: ReturnRequest
} | null

/** One of a request's actions: its words and what it does. */
export interface ReturnActionItem {
  key: "approve" | "reject" | "receive" | "cancel" | "refund" | "label"
  label: string
  run: () => void
}

/**
 * A request's actions by where it stands (adr/0032): decide, receive,
 * refund again, label; `busy` while one is under way. The queue's menu and
 * the phone's bar draw the same list.
 */
export function useReturnActionItems(
  request: ReturnRequest,
  onOpen: (open: Open) => void
): { items: ReturnActionItem[]; busy: boolean } {
  const { t } = useTranslation()
  const approve = useApproveReturn()
  const retry = useRetryRefund()
  const label = useReturnLabel()
  const client = useQueryClient()
  const [checking, setChecking] = useState(false)
  const failed = (failure: unknown) => toast.error(errorText(t, failure))
  // A gift card withdrawal voids the cards and refunds at once: asked first (adr/0025 Ek 2026-11-03)
  const giftRequest = async (): Promise<boolean | null> => {
    if (isGiftRequest(request)) {
      return true
    }
    setChecking(true)
    try {
      // Whether a line is a gift card never changes: a cached read will do
      const lines = await client.query({
        ...returnLinesQuery(request.order_id),
        staleTime: "static",
      })
      return isGiftRequest(request, giftLineIds(lines))
    } catch (failure) {
      failed(failure)
      return null
    } finally {
      setChecking(false)
    }
  }
  const items: ReturnActionItem[] = []
  if (request.status === "requested") {
    items.push(
      {
        key: "approve",
        label: t(`${R}.approve`),
        run: () => {
          // A swap shows what it costs first
          if (request.kind === "exchange") {
            onOpen({ kind: "exchange", request })
            return
          }
          void giftRequest().then((gift) => {
            if (gift) {
              onOpen({ kind: "gift", request })
            } else if (gift === false) {
              approve.mutate(
                { id: request.id },
                { onSuccess: () => toast.success(t(`${R}.approved`)), onError: failed }
              )
            }
          })
        },
      },
      {
        key: "reject",
        label: t(`${R}.reject`),
        run: () => {
          onOpen({ kind: "reject", request })
        },
      }
    )
  }
  if (request.status === "approved") {
    items.push({
      key: "receive",
      label: t(`${R}.receive`),
      run: () => {
        onOpen({ kind: "receive", request })
      },
    })
    // Taken back while the parcel has not left the shopper (order #691); the server checks again
    if (requestCancellable(request)) {
      items.push({
        key: "cancel",
        label: t(`${R}.cancel`),
        run: () => {
          onOpen({ kind: "cancel", request })
        },
      })
    }
  }
  // A swap the shop owes nothing on is done once received; so is a return whose units were all refused
  if (
    request.status === "received" &&
    !allRefused(request) &&
    (request.kind === "return" || Number(request.difference ?? 0) < 0)
  ) {
    items.push({
      key: "refund",
      label: t(`${R}.retryRefund`),
      run: () => {
        retry.mutate(request.id, {
          onSuccess: () => toast.success(t(`${R}.refunded`)),
          onError: failed,
        })
      },
    })
  }
  // A cancelled request's label is for a return the carrier no longer takes
  if (request.return_label_file_id && request.status !== "canceled") {
    items.push({
      key: "label",
      label: t(`${R}.label`),
      run: () => {
        // A link from the server, not a blob: the installed panel's sheet opens it too
        const tab = prepareTab({ blob: false })
        label.mutate(request.id, {
          onSuccess: (url) => {
            showFile(tab, url, "label.pdf")
          },
          onError: (failure) => {
            tab?.close()
            failed(failure)
          },
        })
      },
    })
  }
  return { items, busy: approve.isPending || retry.isPending || checking }
}

/** A request's actions in a menu (the queue's row, its window on a wide screen). */
export function ReturnActions({
  request,
  onOpen,
}: {
  request: ReturnRequest
  onOpen: (open: Open) => void
}) {
  const { t } = useTranslation()
  const { items, busy } = useReturnActionItems(request, onOpen)
  if (items.length === 0) {
    return null
  }
  return (
    <span className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="outline" aria-label={t(`${R}.actions`)} disabled={busy}>
            <EllipsisVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {items.map((item) => (
            <DropdownMenuItem key={item.key} onSelect={item.run}>
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

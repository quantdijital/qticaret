import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { CancelOrderDialog } from "./cancel-order-dialog"
import { ChargebackDialog } from "./chargeback-dialog"
import { EditOrderDialog } from "./edit-dialog"
import { OpenReturnDialog } from "./open-return-dialog"
import { RefundDialog } from "./refund-dialog"
import { ShipDialog } from "./ship-dialog"
import type { OrderActionsModel } from "./use-order-actions"
import { hapticSuccess } from "@/lib/app/haptics"

/** The dialogs behind the order's actions, each behind a question (docs/06 §6). */
export function OrderActionDialogs({ model }: { model: OrderActionsModel }) {
  const { t } = useTranslation()
  const { order, state, money, dialog, setDialog, close, done, failed } = model
  const { ship, deliver, capture, returnable } = model
  const unmount = () => {
    setDialog(null)
  }
  return (
    <>
      {dialog === "return" && returnable ? (
        <OpenReturnDialog orderId={order.id} returnable={returnable} onClose={unmount} />
      ) : null}
      <ShipDialog
        // A fresh dialog each time it opens: no counts left from the last one
        key={dialog === "ship" ? "ship-open" : "ship-closed"}
        order={order}
        items={state.ship?.items ?? []}
        rest={state.ship?.rest}
        packed={(state.ship?.fulfillment_id ?? null) !== null}
        birfatura={state.birfatura_ships === true}
        wholeOnly={model.wholeOnly}
        open={dialog === "ship"}
        busy={ship.isPending}
        onOpenChange={close}
        onConfirm={(notify, parcels, tracking) => {
          ship.mutate(
            { notify, packed: parcels.packed, items: parcels.items, tracking },
            {
              onSuccess: () => {
                hapticSuccess()
                done("orders.ship.done")()
              },
              onError: failed,
            }
          )
        }}
      />
      <ConfirmDialog
        open={dialog === "deliver"}
        onOpenChange={close}
        title={t("orders.deliver.title")}
        description={t("orders.deliver.description")}
        confirmLabel={t("orders.actions.deliver")}
        onConfirm={() => {
          deliver.mutate(state.deliver, {
            onSuccess: done("orders.deliver.done"),
            onError: failed,
          })
        }}
      />
      <ConfirmDialog
        open={dialog === "capture"}
        onOpenChange={close}
        title={t("orders.capture.title")}
        description={t("orders.capture.description")}
        confirmLabel={t("orders.actions.capture")}
        onConfirm={() => {
          capture.mutate(state.capture, {
            onSuccess: done("orders.capture.done"),
            onError: failed,
          })
        }}
      />
      {dialog === "chargeback" && money ? (
        <ChargebackDialog
          orderId={order.id}
          displayId={order.display_id ?? 0}
          paid={money.paid}
          open
          onOpenChange={close}
        />
      ) : null}
      {dialog === "edit" ? <EditOrderDialog order={order} onClose={unmount} /> : null}
      {/* Mounted while open: each opening is a new refund, with a key of its own */}
      {dialog === "refund" && money ? (
        <RefundDialog order={order} money={money} open onOpenChange={close} />
      ) : null}
      <CancelOrderDialog order={order} open={dialog === "cancel"} onOpenChange={close} />
    </>
  )
}

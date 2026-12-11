import { Loader2, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { AccountActions } from "@/features/settings/account-actions"

const W = "settings.migration.woocommerce"

interface WooKeyRemovalProps {
  actions: AccountActions
  /** `offer`: the result's box saying why (security follow-up L3); `button`: the button alone. */
  variant?: "offer" | "button"
}

/**
 * The saved WooCommerce key deleted from the panel, after a confirmation:
 * the old site's domain may pass to someone else once it closes, and the
 * key would still be sent to it. The difference can no longer be taken.
 */
export function WooKeyRemoval({ actions, variant = "button" }: WooKeyRemovalProps) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const button = (
    <Button
      variant="outline"
      size={variant === "offer" ? "default" : "sm"}
      className={variant === "offer" ? "self-start" : undefined}
      disabled={actions.busy}
      onClick={() => {
        setConfirming(true)
      }}
    >
      {actions.remove.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />}
      {t(`${W}.removeKey`)}
    </Button>
  )
  return (
    <>
      {variant === "offer" ? (
        <section
          className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3 shadow-card"
          data-testid="woo-key-offer"
        >
          <h3 className="text-sm font-medium">{t(`${W}.removeTitle`)}</h3>
          <p className="text-[13px] text-muted-foreground">{t(`${W}.removeOffer`)}</p>
          {button}
        </section>
      ) : (
        button
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t(`${W}.removeConfirmTitle`)}
        description={t(`${W}.removeConfirmText`)}
        confirmLabel={t(`${W}.removeKey`)}
        destructive
        onConfirm={() => {
          setConfirming(false)
          actions.disconnect()
        }}
      />
    </>
  )
}

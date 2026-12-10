import { RotateCcw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useMe } from "@/features/auth/api"
import { useShopRuns } from "@/features/provisioning/api"
import type { TenantDetail } from "@/features/tenants/api"
import { closureView } from "@/features/tenants/closure"
import { ClosureDialog } from "./closure-dialog"

/**
 * "Yeniden aç" on a closed shop whose data is kept (F16.11, the owner's):
 * not a risky action, so a button in the header beside the others, by
 * the closing's own rules (closure.ts).
 */
export function ReopenAction({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const me = useMe()
  const owner = me?.role === "owner"
  const runs = useShopRuns(shop.tenant.id, owner)
  const [open, setOpen] = useState(false)
  const reopen = owner
    ? closureView(shop, runs.data, new Date()).actions.find((each) => each.action === "reopen")
    : undefined
  if (!reopen) {
    return null
  }
  return (
    <>
      <Button
        disabled={!reopen.enabled}
        onClick={() => {
          setOpen(true)
        }}
      >
        <RotateCcw aria-hidden="true" />
        {t("closure.actions.reopen")}
      </Button>
      {open ? (
        <ClosureDialog
          tenantId={shop.tenant.id}
          slug={shop.tenant.slug}
          action="reopen"
          onClose={() => {
            setOpen(false)
          }}
        />
      ) : null}
    </>
  )
}

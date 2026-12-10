import { RotateCcw } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { TenantStatus } from "@qticaret/types/control-plane"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useMe } from "@/features/auth/api"
import { canManageShops } from "@/features/tenants/permissions"
import { moveOf } from "@/features/tenants/status-move"

/**
 * "Geri aç" on a suspended shop's page (adr/0061 §2, Ek C15): for the
 * owner and the operator, as the route table decides. It opens the
 * reason strip under the header (`StatusMoveStrip`), then a step-up.
 * "Askıya al" is a risky action: it sits in the page's "Tehlikeli
 * işlemler" menu (stage two, `DangerMenu`).
 */
export function StatusActions({
  status,
  onResume,
}: {
  status: TenantStatus
  onResume: () => void
}) {
  const { t } = useTranslation()
  const me = useMe()
  if (moveOf(status) !== "resume" || !canManageShops(me?.role)) {
    return null
  }
  return (
    <Button onClick={onResume}>
      <RotateCcw aria-hidden="true" />
      {t("statusMove.resume.open")}
    </Button>
  )
}

import { Scale } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"

/**
 * A calm call to the stock review: how many items differ, that nothing
 * was sent, and the way to decide (a button here, a link elsewhere).
 */
export function StockWaitingAlert({ count, action }: { count: number; action: ReactNode }) {
  const { t } = useTranslation()
  return (
    <Alert data-testid="import-stock-waiting">
      <Scale aria-hidden="true" />
      <AlertDescription>{t("marketplaces.import.stock.waiting", { count })}</AlertDescription>
      <AlertAction>{action}</AlertAction>
    </Alert>
  )
}

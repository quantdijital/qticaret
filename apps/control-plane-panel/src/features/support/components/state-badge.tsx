import { useTranslation } from "react-i18next"
import type { SupportState } from "@qticaret/types/control-plane"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"

// Ours to answer is the one that wants attention; the shop's turn is calm, closed is done
const TONES: Record<SupportState, StatusTone> = {
  waiting_staff: "warning",
  waiting_shop: "info",
  closed: "neutral",
}

/** Where a request stands, in words with a dot. */
export function SupportStateBadge({ state }: { state: SupportState }) {
  const { t } = useTranslation()
  return <StatusBadge tone={TONES[state]}>{t(`support.states.${state}`)}</StatusBadge>
}

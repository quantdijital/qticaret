import { Loader2, Send } from "lucide-react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useSendSummarySample } from "@/features/settings/api/summary-email"
import type { SummaryKind } from "@/features/settings/api/summary-email"
import { errorText } from "@/lib/errors"

const S = "settings.notifications.summary"

/**
 * "Şimdi bir örnek gönder": the summary as one's own role reads it, to
 * one's own address, whether or not it is on (the server limits how often).
 */
export function SummarySampleButton({ kind }: { kind: SummaryKind }) {
  const { t } = useTranslation()
  const send = useSendSummarySample()
  return (
    <Button
      type="button"
      variant="outline"
      disabled={send.isPending}
      onClick={() => {
        send.mutate(kind, {
          onSuccess: () => toast.success(t(`${S}.sampleSent`)),
          onError: (failure) => toast.error(errorText(t, failure)),
        })
      }}
    >
      {send.isPending ? <Loader2 className="animate-spin" /> : <Send />}
      {t(`${S}.sample`)}
    </Button>
  )
}

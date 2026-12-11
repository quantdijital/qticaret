import { Download, Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import type { AiUsageRange } from "@/features/ai/api/usage-report"
import { finishedJob } from "@/features/products/api/sheets"
import type { SheetJob } from "@/features/products/api/sheets"
import { jobResultUrl } from "@/features/settings/api/activity"
import { useJobsMessage } from "@/features/settings/use-jobs-message"
import { errorText } from "@/lib/errors"
import { sdk } from "@/lib/sdk"
import { openDownload } from "@/lib/connection"

const E = "reports.export"

/**
 * "Yapay zekâ kullanımı" as a file, the reports' way (adr/0039): a job
 * (`ai_usage.export`, owner and admin only) made on the server from the
 * same numbers over the same days, an xlsx with every table or one table
 * as CSV; the panel waits for it and Settings > Jobs keeps it for a week.
 * Its download is a personal data read (staff names), audited there.
 */
export function AiUsageExportButton({
  range,
  format,
  table,
}: {
  range: AiUsageRange
  format: "xlsx" | "csv"
  table?: "tasks" | "staff" | "days"
}) {
  const { t } = useTranslation()
  const jobs = useJobsMessage()
  const [running, setRunning] = useState(false)
  const start = async () => {
    setRunning(true)
    try {
      const { async_job: started } = await sdk.client.fetch<{ async_job: SheetJob }>(
        "/admin/async-jobs",
        {
          method: "POST",
          body: {
            type: "ai_usage.export",
            input: { ...range, format, ...(table ? { table } : {}) },
          },
        }
      )
      const job = await finishedJob(started.id)
      if (job.status === "succeeded") {
        await openDownload(await jobResultUrl(job.id))
      } else if (job.status === "queued" || job.status === "running") {
        toast.info(t(jobs(`${E}.later`)))
      } else {
        toast.error(job.error_message ?? t(`${E}.failed`))
      }
    } catch (failure) {
      toast.error(errorText(t, failure))
    } finally {
      setRunning(false)
    }
  }
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={running}
      onClick={() => {
        void start()
      }}
    >
      {running ? <Loader2 className="animate-spin" /> : <Download />}
      {t(format === "xlsx" ? `${E}.excel` : `${E}.csv`)}
    </Button>
  )
}

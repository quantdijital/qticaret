import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { finishedJob } from "@/features/products/api/sheets"
import { errorText } from "@/lib/errors"
import type { MarketplaceChannel } from "./channels"
import { pushSummaryOf } from "./listing-state"
import { listingsKeyOf, useMatchListings, usePushListings } from "./listings-api"

/**
 * "Gönder" and "Mevcut ilanları eşle" as the shop sees them: the job
 * starts, one toast says it is working, then what it did. Products left
 * for later (the job's time ran out before their batch, `deferred`) are
 * kept so "Kalanları gönder" sends them again; unchanged ones are skipped
 * by the server, so sending the same set again costs nothing.
 */
export function useSendListings(channel: MarketplaceChannel) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const push = usePushListings(channel)
  const match = useMatchListings(channel)
  const [deferred, setDeferred] = useState<{ ids: string[]; count: number } | null>(null)
  const [running, setRunning] = useState(false)
  const P = "marketplaces.products"

  const follow = async (jobId: string, ids: string[]) => {
    const id = `marketplace-job-${jobId}`
    toast.loading(t(`${P}.working`), { id })
    setRunning(true)
    try {
      const job = await finishedJob(jobId)
      const summary = pushSummaryOf(job.result_summary)
      if (job.status === "failed") {
        toast.error(t(`${P}.failed`), { id })
      } else {
        toast.success(t(`${P}.done`, summary), { id })
      }
      setDeferred(summary.deferred > 0 ? { ids, count: summary.deferred } : null)
    } catch (failure) {
      toast.error(errorText(t, failure), { id })
    } finally {
      setRunning(false)
      void client.invalidateQueries({ queryKey: listingsKeyOf(channel) })
    }
  }

  const send = (ids: string[], force = false) => {
    if (ids.length === 0) {
      return
    }
    push.mutate(
      { product_ids: ids, force },
      {
        onSuccess: ({ job_id }) => void follow(job_id, ids),
        onError: (error) => toast.error(errorText(t, error)),
      }
    )
  }

  const matchAll = () => {
    match.mutate(undefined, {
      onSuccess: ({ job_id }) => void follow(job_id, []),
      onError: (error) => toast.error(errorText(t, error)),
    })
  }

  return {
    send,
    matchAll,
    /** Products the last push left for later, and how many listings. */
    deferred,
    busy: running || push.isPending || match.isPending,
  }
}

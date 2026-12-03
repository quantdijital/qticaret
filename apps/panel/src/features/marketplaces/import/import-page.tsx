import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useParams, useSearch } from "@tanstack/react-router"
import { Lock, PlugZap } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Stepper } from "@qticaret/admin-ui/patterns/stepper"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useCan } from "@/features/auth/api/staff"
import {
  CHANNEL_FLAGS,
  CHANNEL_NAMES,
  CHANNEL_PATHS,
  isMarketplaceChannel,
} from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { currentRunQuery, importsKeyOf } from "@/features/marketplaces/import/import-api"
import type { ImportRun } from "@/features/marketplaces/import/import-api"
import { stepOf } from "@/features/marketplaces/import/import-model"
import { ImportOptionsStep } from "@/features/marketplaces/import/import-options-step"
import { ImportProgressStep } from "@/features/marketplaces/import/import-progress-step"
import { ReviewStep } from "@/features/marketplaces/import/review-step"
import { ScanStep } from "@/features/marketplaces/import/scan-step"
import { useFeatureState } from "@/features/settings/api/features"
import { providerAccountsQuery } from "@/features/settings/api/payments"
import { errorText } from "@/lib/errors"

const M = "marketplaces.import"

type Screen = "scan" | "review" | "options" | "progress"

/** A screen picked by hand (a ready or finished run's items or options), for the run state it was picked in. */
interface ChosenView {
  at: string
  screen: "review" | "options"
}

/** Items read again when the run moves on: its state and its counts' work. */
const signatureOf = (run: ImportRun) =>
  `${run.id}|${run.status}|${String(run.counts.done)}|${String(run.counts.failed)}|${String(run.counts.unresolved)}`

/**
 * "Pazaryerinden ürün çek": the seller's products on the marketplace
 * brought into the catalogue in three steps, Tara, İncele, Aktar. The
 * step comes from the run on the server, so leaving and coming back (or a
 * colleague's run) opens where it stands; an active run is read every few
 * seconds while the tab is visible. Those who cannot change settings see
 * it all with the buttons off.
 */
export function ImportPage({
  channel,
  stockReview = false,
}: {
  channel: MarketplaceChannel
  /** Open the result's stock review at once (`?stock=1`). */
  stockReview?: boolean
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const name = CHANNEL_NAMES[channel]
  const on = useFeatureState(CHANNEL_FLAGS[channel])
  const accounts = useQuery({ ...providerAccountsQuery(), enabled: on === true })
  const current = useQuery({ ...currentRunQuery(channel, true), enabled: on === true })
  const canWrite = useCan("settings")
  const [view, setView] = useState<ChosenView>({ at: "", screen: "review" })
  const run = current.data ?? null
  const signature = run ? signatureOf(run) : ""
  const runId = run?.id ?? null

  useEffect(() => {
    if (runId) {
      void client.invalidateQueries({ queryKey: [...importsKeyOf(channel), runId] })
    }
  }, [client, channel, runId, signature])

  const account = accounts.data?.accounts.find((each) => each.provider === channel)
  const connected = account?.state === "connected" || account?.state === "unverified"
  const back = {
    to: CHANNEL_PATHS[channel],
    search: { part: "products" },
    label: t(`${M}.back`, { name }),
  }
  const header = (
    <PageHeader
      title={t(`${M}.title`, { name })}
      description={t(`${M}.description`, { name })}
      back={back}
    />
  )
  if (on === false) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <p className="text-sm text-muted-foreground">{t(`marketplaces.${channel}.off`)}</p>
      </div>
    )
  }
  const failed = current.error ?? accounts.error
  if (failed) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <ErrorState
          text={errorText(t, failed)}
          onRetry={() => {
            void current.refetch()
            void accounts.refetch()
          }}
        />
      </div>
    )
  }
  if (on === undefined || current.isPending || accounts.isPending) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <LoadingRows rows={6} />
      </div>
    )
  }

  // The chosen screen holds for the run's state it was chosen in; a new state starts from its own
  const chosen = run && view.at === `${run.id}|${run.status}` ? view.screen : null
  const editable = run?.status === "ready" || run?.status === "done"
  const screen: Screen =
    !run || stepOf(run) === "scan"
      ? "scan"
      : editable && chosen === "options"
        ? "options"
        : run.status === "ready" || (run.status === "done" && chosen === "review")
          ? "review"
          : "progress"
  const shown = screen === "scan" ? "scan" : screen === "review" ? "review" : "import"
  const order = ["scan", "review", "import"] as const
  const at = order.indexOf(shown)
  const writable = canWrite && connected
  const choose = (next: "review" | "options") => {
    if (run) {
      setView({ at: `${run.id}|${run.status}`, screen: next })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {header}
      <div className="rounded-lg border bg-card px-5 py-5 shadow-card">
        <Stepper
          steps={order.map((key, index) => ({
            key,
            title: t(`${M}.steps.${key}`),
            done: index < at || (key === "import" && run?.status === "done"),
          }))}
          currentKey={shown}
        />
      </div>
      {!canWrite ? (
        <Alert data-testid="import-read-only">
          <Lock aria-hidden="true" />
          <AlertDescription>{t(`${M}.readOnly`)}</AlertDescription>
        </Alert>
      ) : null}
      {canWrite && !connected ? (
        <Alert data-testid="import-not-connected">
          <PlugZap aria-hidden="true" />
          <AlertDescription>{t(`${M}.notConnected`, { name })}</AlertDescription>
          <AlertAction>
            <Button asChild size="sm" variant="outline">
              <Link to={CHANNEL_PATHS[channel]} search={{ part: "general" }}>
                {t(`${M}.openAccount`)}
              </Link>
            </Button>
          </AlertAction>
        </Alert>
      ) : null}
      {screen === "scan" ? <ScanStep channel={channel} run={run} writable={writable} /> : null}
      {screen === "review" && run ? (
        <ReviewStep
          channel={channel}
          run={run}
          writable={writable}
          onNext={() => {
            choose("options")
          }}
        />
      ) : null}
      {screen === "options" && run ? (
        <ImportOptionsStep
          channel={channel}
          run={run}
          writable={writable}
          onBack={() => {
            choose("review")
          }}
        />
      ) : null}
      {screen === "progress" && run ? (
        <ImportProgressStep
          channel={channel}
          run={run}
          writable={writable}
          stockReview={stockReview}
          onReview={() => {
            choose("review")
          }}
        />
      ) : null}
    </div>
  )
}

/** The route's page: its channel from the address (the route turned any other away). */
export function ImportRoute() {
  const { channel } = useParams({ from: "/_auth/settings/marketplaces/$channel/import" })
  const { stock } = useSearch({ from: "/_auth/settings/marketplaces/$channel/import" })
  return isMarketplaceChannel(channel) ? (
    <ImportPage key={channel} channel={channel} stockReview={stock === true} />
  ) : null
}

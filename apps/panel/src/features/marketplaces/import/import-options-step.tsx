import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowLeft, CircleAlert, Play, RefreshCw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Alert, AlertAction, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import { CHANNEL_NAMES } from "@/features/marketplaces/channels"
import type { MarketplaceChannel } from "@/features/marketplaces/channels"
import { ChoiceList } from "@/features/marketplaces/import/choice-list"
import {
  PERCENT_MAX,
  PERCENT_MIN,
  failureCode,
  itemCountQuery,
  useStartImport,
  useStartScan,
} from "@/features/marketplaces/import/import-api"
import type { ImportRun, PriceRule } from "@/features/marketplaces/import/import-api"
import {
  EXAMPLE_PRICE,
  examplePrice,
  formOf,
  percentProblem,
  serverErrorKey,
  startBodyOf,
} from "@/features/marketplaces/import/import-model"
import type { OptionsForm } from "@/features/marketplaces/import/import-model"
import { SwitchRow } from "@/features/marketplaces/import/import-parts"
import { formatLira } from "@/features/marketplaces/price-rule"
import { errorText } from "@/lib/errors"
import { purchasesAllowed } from "@/lib/connection"

const M = "marketplaces.import.options"
const PLAN_LIMIT = "marketplaces.import_plan_limit"
/** The scan is past a day (contract change 6): the alert offers to scan again. */
const SCAN_STALE = "marketplaces.import_scan_stale"

/**
 * Aktar, before it starts: safe defaults shown as plain settings (draft,
 * stock, the marketplace's price kept, our price the same), an example
 * line for the price (display only: the server works out the real one),
 * and a confirm that says what will happen in numbers.
 */
export function ImportOptionsStep({
  channel,
  run,
  writable,
  onBack,
}: {
  channel: MarketplaceChannel
  run: ImportRun
  writable: boolean
  onBack: () => void
}) {
  const { t } = useTranslation()
  const name = CHANNEL_NAMES[channel]
  const canSeePlan = useCan("settings")
  const [form, setForm] = useState<OptionsForm>(() => formOf(run.options))
  const [touched, setTouched] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const start = useStartImport(channel)
  const rescan = useStartScan(channel)
  // The run's own counts by choice (contract change 3) hold while nothing is imported yet;
  // after an import they count done items too, so the pending ones are read one row each
  const byAction = run.status === "ready" ? run.counts.by_action : undefined
  const counting = byAction === undefined
  const creates = useQuery({
    ...itemCountQuery(channel, run.id, { action: "create", status: "pending" }),
    enabled: counting,
  })
  const links = useQuery({
    ...itemCountQuery(channel, run.id, { action: "link", status: "pending" }),
    enabled: counting,
  })
  const skips = useQuery({
    ...itemCountQuery(channel, run.id, { action: "skip" }),
    enabled: counting,
  })
  const toCreate = byAction?.create ?? creates.data ?? 0
  const toLink = byAction?.link ?? links.data ?? 0
  const toSkip = byAction?.skip ?? skips.data ?? 0
  const problem = percentProblem(form)
  const body = startBodyOf(form)
  const change = (next: Partial<OptionsForm>) => {
    setForm((was) => ({ ...was, ...next }))
  }
  const price = examplePrice(form)
  const code = start.isError ? failureCode(start.error) : null

  return (
    <div className="flex flex-col gap-4">
      <SectionCard title={t(`${M}.title`)} description={t(`${M}.description`)}>
        <div className="flex flex-col gap-5">
          <SwitchRow
            id="import-draft"
            label={t(`${M}.draft`)}
            hint={t(`${M}.draftHint`)}
            checked={!form.publish}
            onChange={(draft) => {
              change({ publish: !draft })
            }}
            disabled={!writable}
          />
          <SwitchRow
            id="import-stock"
            label={t(`${M}.stock`)}
            hint={`${t(`${M}.stockHint`)} ${t(`${M}.stockRule`)}`}
            checked={form.importStock}
            onChange={(importStock) => {
              change({ importStock })
            }}
            disabled={!writable}
          />
          <SwitchRow
            id="import-keep-prices"
            label={t(`${M}.keepPrices`)}
            hint={t(`${M}.keepPricesHint`, { name })}
            checked={form.keepPrices}
            onChange={(keepPrices) => {
              change({ keepPrices })
            }}
            disabled={!writable}
          />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium" id="import-price-rule-label">
              {t(`${M}.price`)}
            </span>
            <p className="text-[13px] text-muted-foreground">{t(`${M}.priceHint`)}</p>
            <ChoiceList<PriceRule>
              label={t(`${M}.price`)}
              value={form.priceRule}
              onChange={(priceRule) => {
                change({ priceRule })
              }}
              disabled={!writable}
              className="md:grid-cols-3"
              choices={[
                { value: "same", label: t(`${M}.rules.same`), hint: t(`${M}.rules.sameHint`) },
                {
                  value: "percent",
                  label: t(`${M}.rules.percent`),
                  hint: t(`${M}.rules.percentHint`),
                  extra: (
                    <div className="flex flex-col gap-1">
                      <NumberField
                        id="import-percent"
                        aria-label={t(`${M}.rules.percent`)}
                        aria-invalid={touched && problem !== null}
                        aria-describedby="import-percent-error"
                        placeholder={t(`${M}.percentPlaceholder`)}
                        min={PERCENT_MIN}
                        max={PERCENT_MAX}
                        suffix="%"
                        className="w-36"
                        value={form.percent}
                        disabled={!writable}
                        onChange={(event) => {
                          change({ percent: event.target.value })
                        }}
                        onBlur={() => {
                          setTouched(true)
                        }}
                      />
                      {touched && problem ? (
                        <span id="import-percent-error" className="text-xs text-destructive-text">
                          {t(`${M}.percentErrors.${problem}`, {
                            min: PERCENT_MIN,
                            max: PERCENT_MAX,
                          })}
                        </span>
                      ) : null}
                    </div>
                  ),
                },
                { value: "none", label: t(`${M}.rules.none`), hint: t(`${M}.rules.noneHint`) },
              ]}
            />
            <p className="text-sm" data-testid="import-price-example">
              {price === null
                ? form.priceRule === "none"
                  ? t(`${M}.exampleNone`)
                  : t(`${M}.exampleWaiting`)
                : t(`${M}.example`, {
                    remote: formatLira(EXAMPLE_PRICE),
                    ours: formatLira(price),
                    name,
                  })}
            </p>
          </div>
        </div>
      </SectionCard>
      {start.isError ? (
        <Alert variant="destructive" data-testid="import-start-error">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>
            {code === PLAN_LIMIT
              ? t(`${M}.planLimit`, { count: toCreate })
              : code?.startsWith("marketplaces.import_")
                ? t(serverErrorKey(code), { defaultValue: errorText(t, start.error) })
                : errorText(t, start.error)}
          </AlertDescription>
          {code === PLAN_LIMIT && canSeePlan && purchasesAllowed() ? (
            <AlertAction>
              <Button asChild size="sm" variant="outline">
                <Link to="/settings/subscription">{t(`${M}.seePlan`)}</Link>
              </Button>
            </AlertAction>
          ) : null}
          {/* A scan past a day: its prices would be fixed on the listings, so it is read again */}
          {code === SCAN_STALE ? (
            <AlertAction>
              <Button
                size="sm"
                variant="outline"
                data-testid="import-rescan"
                disabled={!writable || rescan.isPending}
                onClick={() => {
                  rescan.mutate({ include_archived: run.include_archived ?? false })
                }}
              >
                <RefreshCw />
                {t("marketplaces.import.scan.again")}
              </Button>
            </AlertAction>
          ) : null}
        </Alert>
      ) : null}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" onClick={onBack}>
          <ArrowLeft />
          {t(`${M}.back`)}
        </Button>
        <Button
          type="button"
          disabled={!writable || start.isPending}
          onClick={() => {
            setTouched(true)
            if (body) {
              setConfirming(true)
            }
          }}
        >
          <Play />
          {t(`${M}.start`)}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t(`${M}.confirmTitle`)}
        description={t(form.publish ? `${M}.confirmPublished` : `${M}.confirmDraft`)}
        confirmLabel={t(`${M}.confirm`)}
        onConfirm={() => {
          if (body) {
            start.mutate({ runId: run.id, body })
          }
        }}
      >
        <ul className="flex flex-col gap-1 text-sm" data-testid="import-confirm-summary">
          <li>
            {t(`${M}.summary.create`, {
              count: toCreate,
              formatted: formatCount(toCreate),
            })}
          </li>
          <li>
            {t(`${M}.summary.link`, {
              count: toLink,
              formatted: formatCount(toLink),
            })}
          </li>
          <li>
            {t(`${M}.summary.skip`, {
              count: toSkip,
              formatted: formatCount(toSkip),
            })}
          </li>
          {run.counts.unresolved > 0 ? (
            <li className="text-warning-text">
              {t(`${M}.summary.waiting`, { count: run.counts.unresolved })}
            </li>
          ) : null}
        </ul>
      </ConfirmDialog>
    </div>
  )
}

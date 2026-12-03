import { ArrowUpCircle } from "lucide-react"
import { useState } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatDateTime, formatRelative } from "@qticaret/admin-ui/lib/format"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useMe } from "@/features/auth/api"
import { Facts } from "@/features/billing/components/facts"
import { useRunAction, useShopRuns } from "@/features/provisioning/api"
import { upgradeRule } from "@/features/provisioning/rules"
import { codeText } from "@/features/provisioning/words"
import type { TenantDetail } from "@/features/tenants/api"
import { canManageShops } from "@/features/tenants/permissions"
import { errorText } from "@/lib/errors"
import { isStepUpCancelled } from "@/lib/step-up"
import { imageRows } from "./image-rows"
import { RollbackAction } from "./rollback-action"
import { RunStatusBadge } from "./run-card"

/**
 * The shop's "Sürüm yükseltme" card (audit 3.1), for who runs shops: its
 * last upgrade (how it went, why it stopped) and "Sürümü yükselt", asked
 * first and behind a step-up. F16, a shop of images: the images it runs
 * and ran before, and "Önceki imaja dön". Its steps follow in the latest
 * run's card beside it on the "Altyapı" tab (stage two).
 */
export function UpgradeCard({ shop }: { shop: TenantDetail }) {
  const { t } = useTranslation()
  const id = shop.tenant.id
  // The runs are who runs shops' (route-table-provisioning.ts): asked only for them, whoever mounts the card
  const me = useMe()
  const runs = useShopRuns(id, canManageShops(me?.role))
  const run = useRunAction(id)
  const [asking, setAsking] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const rule = upgradeRule(runs.data, shop)
  const last = runs.data?.runs.find((each) => each.kind === "upgrade") ?? null
  const images = runs.data?.images ?? null
  // Where shops run from images, the old release keeps running through the migrations
  const ofImages = runs.data?.provisioner === "docker" || images !== null
  const upgrades: [string, ReactNode][] = last
    ? [
        [
          t("upgrade.last"),
          <span key="last" className="flex flex-wrap items-center gap-2">
            <RunStatusBadge status={last.status} />
            {`${formatRelative(last.started_at)} · ${formatDateTime(last.started_at)}`}
          </span>,
        ],
        ...(last.status === "failed"
          ? ([[t("backup.failedReason"), codeText(t, last.error_code)]] as [string, ReactNode][])
          : []),
      ]
    : [[t("upgrade.last"), t("upgrade.never")]]
  const rows = images ? [...imageRows(t, images), ...upgrades] : upgrades
  return (
    <SectionCard
      title={t("upgrade.title")}
      description={t(ofImages ? "upgrade.textImages" : "upgrade.text")}
    >
      <div className="flex flex-col gap-4">
        <Facts rows={rows} />
        <div className="flex flex-col gap-2">
          <Button
            className="w-full justify-start sm:w-auto sm:self-start"
            disabled={!rule.enabled || run.isPending}
            onClick={() => {
              setAsking(true)
            }}
          >
            <ArrowUpCircle aria-hidden="true" />
            {t("upgrade.action")}
          </Button>
          <p className="text-[13px] text-muted-foreground">
            {rule.reason ? t(rule.reason) : t("upgrade.steps")}
          </p>
          {failure ? (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          ) : null}
        </div>
        {images ? <RollbackAction shop={shop} state={runs.data} /> : null}
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("upgrade.confirmTitle")}
        description={t(ofImages ? "upgrade.confirmTextImages" : "upgrade.confirmText", {
          to: shop.version.target?.version ?? "",
        })}
        confirmLabel={t("upgrade.action")}
        onConfirm={() => {
          setAsking(false)
          setFailure(null)
          run.mutate("upgrade", {
            onSuccess: () => {
              toast.success(t("setup.started.upgrade"))
            },
            onError: (error) => {
              if (!isStepUpCancelled(error)) {
                setFailure(errorText(t, error))
              }
            },
          })
        }}
      />
    </SectionCard>
  )
}

import { Lock, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import { HiddenHint, InfoTip } from "@qticaret/admin-ui/patterns/info-tip"
import { Badge } from "@qticaret/admin-ui/ui/badge"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { useStaff } from "@/features/auth/api/staff"
import type { FeatureLock, FeatureState } from "@/features/settings/api/features"
import { featureLock } from "@/features/settings/api/features"
import { useFeatureText } from "@/features/settings/feature-text"

type Locked = Exclude<FeatureLock, null>

const BADGES = {
  platform: "settings.features.lockedBadge",
  not_in_package: "settings.features.notInPackageBadge",
} as const

const REASONS: Record<Locked, string> = {
  platform: "settings.features.locked",
  not_in_package: "settings.features.notInPackage",
  owner_only: "settings.features.ownerOnly",
}

/**
 * One flag on Settings > Features: name, one line and a switch. The full
 * description opens behind the (i). A platform flag, a package flag the
 * package does not grant, and an owner-only flag for anyone else stay
 * visible with their reason and a locked switch (a granted package flag is
 * the shop's to switch, adr/0085 Ek 2026-12-06); a flag that needs another
 * one says so while that one is off (a warning, not a block).
 */
export function FeatureRow({
  feature,
  requires,
  busy,
  onToggle,
}: {
  feature: FeatureState
  /** The flag this one needs, when it is off. */
  requires?: { label: string } | undefined
  busy: boolean
  onToggle: (enabled: boolean) => void
}) {
  const { t } = useTranslation()
  const text = useFeatureText()(feature.key)
  const lock = featureLock(feature, useStaff()?.role === "owner")
  const locked = lock !== null
  const id = `feature-${feature.key}`
  const hintId = `${id}-hint`
  return (
    <li className="flex items-start justify-between gap-4 border-t px-5 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <label htmlFor={id} className="text-sm font-medium">
            {text.label}
          </label>
          {text.description ? (
            <InfoTip name={text.label} hint={text.description} hintId={hintId} />
          ) : null}
          {lock === "platform" || lock === "not_in_package" ? (
            <Badge variant="secondary">
              <Lock aria-hidden="true" />
              {t(BADGES[lock])}
            </Badge>
          ) : null}
        </span>
        <span className="text-[13px] leading-5 text-muted-foreground">
          {lock ? `${text.summary} ${t(REASONS[lock])}` : text.summary}
        </span>
        {requires ? (
          <span className="flex items-start gap-1.5 text-[13px] leading-5 text-warning-text">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {t("settings.features.requires", { name: requires.label })}
          </span>
        ) : null}
        {text.description ? <HiddenHint id={hintId}>{text.description}</HiddenHint> : null}
      </div>
      <Switch
        id={id}
        checked={feature.enabled}
        disabled={locked || busy}
        aria-describedby={text.description ? hintId : undefined}
        onCheckedChange={onToggle}
        className="mt-0.5"
      />
    </li>
  )
}

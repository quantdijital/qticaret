import { useTranslation } from "react-i18next"
import type { InviteStatus } from "@/features/settings/api/migration"
import type { MigrationOverview } from "@/features/settings/api/migration-overview"
import { sourceKindOf } from "@/features/settings/components/migration/source-kind"
import { formatCount } from "@qticaret/admin-ui/lib/format"

const I = "settings.migration.invites.audience"

/** The sources the moved customers came from, each named once, in the panel's words. */
export function audienceSources(overview: MigrationOverview | undefined): string[] {
  const kinds = new Set((overview?.sources ?? []).map(sourceKindOf))
  return [...kinds]
}

interface InviteAudienceProps {
  status: InviteStatus | undefined
  overview: MigrationOverview | undefined
}

/**
 * Who the invitations go to, before they are queued (security follow-up
 * L2): how many in all, how many get the sign-up and how many the sign-in
 * mail (their address has an account here), and where they came from.
 */
export function InviteAudience({ status, overview }: InviteAudienceProps) {
  const { t } = useTranslation()
  const noAccount = status?.no_account ?? 0
  const hasAccount = status?.has_account ?? 0
  const sources = audienceSources(overview)
  return (
    <div className="flex flex-col gap-2" data-testid="invite-audience">
      <dl className="grid grid-cols-3 gap-2">
        {(
          [
            ["total", noAccount + hasAccount],
            ["noAccount", noAccount],
            ["hasAccount", hasAccount],
          ] as const
        ).map(([key, value]) => (
          <div key={key} className="flex h-full flex-col gap-0.5 rounded-md border px-3 py-2">
            <dt className="text-[13px] text-muted-foreground">{t(`${I}.${key}`)}</dt>
            <dd className="text-lg font-semibold tabular-nums">
              {status ? formatCount(value) : "–"}
            </dd>
          </div>
        ))}
      </dl>
      {sources.length > 0 ? (
        <p className="text-[13px] text-muted-foreground">
          {t(`${I}.sources`, {
            sources: sources.map((kind) => t(`settings.migration.run.sources.${kind}`)).join(", "),
          })}
        </p>
      ) : null}
      {hasAccount > 0 ? (
        <p className="text-[13px] text-muted-foreground">{t(`${I}.signInNote`)}</p>
      ) : null}
    </div>
  )
}

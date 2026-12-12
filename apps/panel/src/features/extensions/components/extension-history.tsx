import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { useCan } from "@/features/auth/api/staff"
import { resourceAuditQuery, staffNamesQuery } from "@/features/settings/api/audit"
import type { AuditEntry } from "@/features/settings/api/audit"
import type { IntegrationView } from "@/features/settings/api/integrations"
import { historyAction } from "../text"

const P = "extensions.page.activity"

/** The changes the page lists; the aside reads the newest from the same answer. */
export const HISTORY = 10

/** Who did it: a person by name, else the key or the platform, as the audit log names them. */
function actorOf(entry: AuditEntry, staff: Map<string, string> | undefined, t: TFunction): string {
  if (entry.actor_type === "user" && entry.actor_id) {
    return staff?.get(entry.actor_id) ?? t("settings.audit.actors.former")
  }
  return t(
    entry.actor_type === "api-key"
      ? "settings.audit.actors.api-key"
      : "settings.audit.actors.system"
  )
}

/** The entry's last changes from the audit log, for a role that may read the log (`audit`). */
function History({ resource }: { resource: { type: string; id: string } }) {
  const { t } = useTranslation()
  const log = useQuery(resourceAuditQuery(resource.type, resource.id, HISTORY))
  const entries = log.data?.audit_entries ?? []
  const ids = [
    ...new Set(
      entries.flatMap((entry) =>
        entry.actor_type === "user" && entry.actor_id ? [entry.actor_id] : []
      )
    ),
  ]
  const staff = useQuery(staffNamesQuery(ids)).data
  return (
    <SectionCard
      title={t(`${P}.history`)}
      flush
      action={
        <Link
          to="/settings/audit"
          search={{ resource: resource.type }}
          className="text-[13px] text-muted-foreground hover:text-foreground"
        >
          {t(`${P}.auditLink`)}
        </Link>
      }
    >
      {entries.length === 0 ? (
        <p className="border-t px-5 py-4 text-sm text-muted-foreground">
          {log.isPending ? t("extensions.live.loading") : t(`${P}.noHistory`)}
        </p>
      ) : (
        <ul className="divide-y border-t">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-col gap-0.5 px-5 py-3 text-[13px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
            >
              <span className="min-w-0 truncate">{historyAction(entry, t)}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {formatDateTime(entry.created_at)} · {actorOf(entry, staff, t)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

/** The provider's last failed calls, as the integrations overview keeps them. */
function Errors({ row }: { row: IntegrationView }) {
  const { t } = useTranslation()
  return (
    <SectionCard title={t(`${P}.errors`)} flush>
      {row.failures.length === 0 ? (
        <p className="border-t px-5 py-4 text-sm text-muted-foreground">{t(`${P}.noErrors`)}</p>
      ) : (
        <ul className="divide-y border-t">
          {row.failures.map((failure) => (
            <li key={`${failure.at}-${failure.path}`} className="flex flex-col gap-0.5 px-5 py-3">
              <span className="font-mono text-[12px]">
                {failure.method} {failure.path}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {formatDateTime(failure.at)} · {failure.code}
                {failure.status ? ` · ${String(failure.status)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

/** Whether the page has an Etkinlik tab: a log the role may read, or a provider's calls. */
export function useHasActivity(
  audit: { type: string; id: string } | undefined,
  row: IntegrationView | undefined
): boolean {
  const allowed = useCan("audit")
  return (allowed && audit !== undefined) || row !== undefined
}

/** Etkinlik: who changed it and when, then the provider's failed calls. */
export function ExtensionActivity({
  audit,
  row,
}: {
  audit: { type: string; id: string } | undefined
  row: IntegrationView | undefined
}) {
  const allowed = useCan("audit")
  return (
    <>
      {allowed && audit ? <History resource={audit} /> : null}
      {row ? <Errors row={row} /> : null}
    </>
  )
}

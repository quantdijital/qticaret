import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import { resourceAuditQuery, staffNamesQuery } from "@/features/settings/api/audit"
import type { AuditEntry } from "@/features/settings/api/audit"
import { historyAction } from "../text"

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

/**
 * The entry's last three changes from the audit log, for a role that may
 * read the log (`audit`); none shown to others, nor while there are none.
 */
export function SheetHistory({ resource }: { resource: { type: string; id: string } }) {
  const { t } = useTranslation()
  const allowed = useCan("audit")
  const log = useQuery({ ...resourceAuditQuery(resource.type, resource.id), enabled: allowed })
  const entries = log.data?.audit_entries ?? []
  const ids = [
    ...new Set(
      entries.flatMap((entry) =>
        entry.actor_type === "user" && entry.actor_id ? [entry.actor_id] : []
      )
    ),
  ]
  const staff = useQuery(staffNamesQuery(ids)).data
  if (!allowed || entries.length === 0) {
    return null
  }
  return (
    <section className="flex flex-col gap-2" aria-labelledby="extension-history">
      <div className="flex items-baseline justify-between">
        <h3 id="extension-history" className="text-sm font-semibold">
          {t("extensions.sheet.history")}
        </h3>
        <Link
          to="/settings/audit"
          search={{ resource: resource.type }}
          className="text-[13px] text-muted-foreground hover:text-foreground"
        >
          {t("extensions.sheet.auditLink")}
        </Link>
      </div>
      <ul className="divide-y rounded-lg border">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className="flex flex-col gap-0.5 px-3.5 py-2.5 text-[13px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
          >
            <span className="min-w-0 truncate">{historyAction(entry, t)}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {formatDateTime(entry.created_at)} · {actorOf(entry, staff, t)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

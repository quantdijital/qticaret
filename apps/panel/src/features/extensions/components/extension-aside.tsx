import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import { OWNER_ONLY_FLAGS } from "@/features/settings/api/features"
import { resourceAuditQuery } from "@/features/settings/api/audit"
import type { Fact } from "../facts"
import { line } from "../facts"
import { extensionLink } from "../links"
import { RELATED } from "../registry"
import type { ExtensionView } from "../state"
import { useLineText } from "../text"
import { HISTORY } from "./extension-history"
import { ExtensionMark } from "./extension-mark"
import { ExtensionStatusLine } from "./extension-status"

const P = "extensions.page"

/** The entry's facts: its reading's own, then who may change it and the package. */
function factsOf(view: ExtensionView, updated: string | undefined): Fact[] {
  const { entry, reading, status } = view
  const own = [...(reading?.strip ?? []), ...(reading?.details ?? [])].filter(
    (fact) => fact.label !== "state"
  )
  const facts: Fact[] = [...own]
  if (updated && !own.some((fact) => fact.label === "updated")) {
    facts.push({ label: "updated", value: formatDateTime(updated) })
  }
  facts.push({
    label: "who",
    value: line(
      entry.flag && OWNER_ONLY_FLAGS.includes(entry.flag) ? "facts.owner" : "facts.staff"
    ),
  })
  facts.push({
    label: "package",
    value: line(status === "not_in_package" ? "notInPackage" : "facts.inPackage"),
  })
  return facts
}

/** Its RELATED entries, else up to three others of its category: the next pages to look at. */
function relatedOf(view: ExtensionView, views: readonly ExtensionView[]): ExtensionView[] {
  const ids = RELATED[view.entry.id]
  const pick = ids
    ? views.filter((each) => ids.includes(each.entry.id))
    : views.filter(
        (each) => each.entry.category === view.entry.category && each.entry.id !== view.entry.id
      )
  return pick.slice(0, 3)
}

/**
 * The page's right column: where the entry stands (its state, account
 * facts, last change, who may change it, the package), then the entries
 * that belong with it, each a link to its own page.
 */
export function ExtensionAside({
  view,
  views,
}: {
  view: ExtensionView
  views: readonly ExtensionView[]
}) {
  const { t } = useTranslation()
  const text = useLineText()
  const mayAudit = useCan("audit")
  const audit = view.entry.audit
  const log = useQuery({
    ...resourceAuditQuery(audit?.type ?? "", audit?.id ?? "", HISTORY),
    enabled: mayAudit && audit !== undefined,
  })
  const facts = factsOf(view, log.data?.audit_entries[0]?.created_at)
  const related = relatedOf(view, views)
  return (
    <aside className="flex flex-col gap-5">
      <section aria-labelledby="extension-facts" className="rounded-lg border bg-card">
        <h2 id="extension-facts" className="px-4 pt-3.5 pb-2 text-sm font-semibold">
          {t(`${P}.facts`)}
        </h2>
        <dl className="flex flex-col divide-y text-[13px]">
          {view.status === "tool" ? null : (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <dt className="text-muted-foreground">{t("extensions.facts.state")}</dt>
              <dd className="min-w-0">
                <ExtensionStatusLine status={view.status} live={view.reading?.live} />
              </dd>
            </div>
          )}
          {facts.map((fact) => (
            <div key={fact.label} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
              <dt className="shrink-0 text-muted-foreground">
                {t(`extensions.facts.${fact.label}`)}
              </dt>
              <dd className="min-w-0 truncate text-right tabular-nums">{text(fact.value)}</dd>
            </div>
          ))}
        </dl>
      </section>
      {related.length > 0 ? (
        <section aria-labelledby="extension-related" className="flex flex-col gap-2">
          <h2 id="extension-related" className="px-0.5 text-sm font-semibold">
            {t(`${P}.related`)}
          </h2>
          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            {related.map((other) => (
              <li key={other.entry.id}>
                <Link
                  {...extensionLink(other.entry.id)}
                  className="flex items-center gap-3 px-4 py-2.5 transition-colors duration-150 outline-none hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  {other.entry.mark && "file" in other.entry.mark ? (
                    <ExtensionMark mark={other.entry.mark} />
                  ) : null}
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium">
                      {t(`extensions.items.${other.entry.id}.name`)}
                    </span>
                    {other.status === "tool" ? (
                      <span className="truncate text-xs text-muted-foreground">
                        {t(`extensions.items.${other.entry.id}.text`)}
                      </span>
                    ) : (
                      <ExtensionStatusLine
                        status={other.status}
                        live={other.reading?.live}
                        className="text-xs"
                      />
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  )
}

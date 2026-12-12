import { Link } from "@tanstack/react-router"
import { Fragment } from "react"
import { useTranslation } from "react-i18next"
import { extensionLink } from "../links"
import { RELATED } from "../registry"
import type { ExtensionView } from "../state"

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

/** The page's last line: the entries that belong with this one, each a link to its page. */
export function ExtensionRelated({
  view,
  views,
}: {
  view: ExtensionView
  views: readonly ExtensionView[]
}) {
  const { t } = useTranslation()
  const related = relatedOf(view, views)
  if (related.length === 0) {
    return null
  }
  return (
    <nav
      aria-label={t("extensions.page.related")}
      className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t pt-6 text-[13px]"
    >
      <span className="text-muted-foreground">{t("extensions.page.related")}:</span>
      {related.map((other, index) => (
        <Fragment key={other.entry.id}>
          {index > 0 ? (
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
          ) : null}
          <Link
            {...extensionLink(other.entry.id)}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            {t(`extensions.items.${other.entry.id}.name`)}
          </Link>
        </Fragment>
      ))}
    </nav>
  )
}

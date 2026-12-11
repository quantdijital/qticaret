import { Link } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { screenOf } from "../links"
import type { ExtensionView } from "../state"
import { ExtensionMark } from "./extension-mark"
import { useLineText } from "../text"
import { ExtensionStatusLine } from "./extension-status"

/**
 * What waits for the shop, only while something does: each with the one
 * action that fixes it, on the screen where it is done.
 */
export function AttentionBox({ views }: { views: readonly ExtensionView[] }) {
  const { t } = useTranslation()
  const text = useLineText()
  if (views.length === 0) {
    return null
  }
  return (
    <section
      aria-label={t("extensions.attentionLabel")}
      className="overflow-hidden rounded-lg border border-warning/35 bg-warning-soft/40"
    >
      <ul className="divide-y divide-warning/20">
        {views.map(({ entry, reading }) => (
          <li key={entry.id} className="flex items-center gap-3 px-4 py-2.5 md:px-5">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-warning" />
            <p className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{t(`extensions.items.${entry.id}.name`)}</span>{" "}
              <span className="text-muted-foreground">· {text(reading?.attention?.line)}</span>
            </p>
            <Button asChild variant="outline" size="sm" className="shrink-0 bg-card">
              <Link {...screenOf(entry.id)}>
                {t(`extensions.${reading?.attention?.action ?? "actions.finish"}`)}
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The connected services, as cards with their marks: the shop's outside world at a glance. */
export function ConnectedServices({
  views,
  onOpen,
}: {
  views: readonly ExtensionView[]
  onOpen: (id: string) => void
}) {
  const { t } = useTranslation()
  if (views.length === 0) {
    return null
  }
  return (
    <section className="flex flex-col gap-2.5" aria-labelledby="extensions-connected">
      <div className="flex items-baseline justify-between px-0.5">
        <h2 id="extensions-connected" className="text-sm font-semibold">
          {t("extensions.connected.title")}
        </h2>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {t("extensions.connected.count", {
            count: views.length,
            formatted: formatCount(views.length),
          })}
        </span>
      </div>
      {/* Side by side on a wide screen; a row to swipe on a phone */}
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 xl:grid-cols-4">
        {views.map((view) => (
          <li key={view.entry.id} className="w-[11.5rem] shrink-0 snap-start sm:w-auto">
            <button
              type="button"
              onClick={() => {
                onOpen(view.entry.id)
              }}
              className="flex h-full w-full flex-col items-start gap-3 rounded-lg border bg-card p-4 text-left transition-colors duration-150 outline-none hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {view.entry.mark ? <ExtensionMark mark={view.entry.mark} size="card" /> : null}
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-semibold">
                  {t(`extensions.items.${view.entry.id}.name`)}
                </span>
                <ExtensionStatusLine status={view.status} live={view.reading?.live} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

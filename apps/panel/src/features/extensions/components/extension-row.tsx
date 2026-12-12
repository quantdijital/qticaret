import { TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import { OWNER_ONLY_FLAGS } from "@/features/settings/api/features"
import type { ExtensionView } from "../state"
import { useRequiresText } from "../text"
import type { Toggler } from "../use-toggle"
import { ExtensionControl } from "./extension-control"
import { ExtensionMark } from "./extension-mark"
import { ExtensionStatusLine } from "./extension-status"
import type { ExtensionTab } from "../links"

/**
 * One entry of a category's list: its mark, name and line on the left,
 * where it stands in the middle, its control on the right. The row opens
 * the entry's page; its name is the button a keyboard reaches.
 */
export function ExtensionRow({
  view,
  toggler,
  onOpen,
}: {
  view: ExtensionView
  toggler: Toggler
  onOpen: (tab?: ExtensionTab) => void
}) {
  const { t } = useTranslation()
  const requiresText = useRequiresText()
  const { entry, reading, status, lock } = view
  const name = t(`extensions.items.${entry.id}.name`)
  const owner = entry.flag !== undefined && OWNER_ONLY_FLAGS.includes(entry.flag)
  const requires = requiresText(reading?.requires)
  const hintId = `extension-${entry.id}-hint`
  return (
    <li
      className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 transition-colors duration-150 hover:bg-muted/40 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_6.5rem] md:px-5"
      onClick={() => {
        onOpen()
      }}
    >
      <div className="flex min-w-0 items-center gap-3">
        {entry.mark && "file" in entry.mark ? (
          <ExtensionMark mark={entry.mark} className="hidden sm:grid" />
        ) : null}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onOpen()
              }}
              className="truncate text-left text-sm font-medium outline-none hover:underline hover:underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {name}
            </button>
            {owner ? (
              <span className="shrink-0 text-xs text-muted-foreground">
                · {t("extensions.ownerTag")}
              </span>
            ) : null}
          </span>
          <span id={hintId} className="truncate text-[13px] text-muted-foreground">
            {lock ? t(`extensions.lock.${lock}`) : t(`extensions.items.${entry.id}.text`)}
          </span>
          {requires ? (
            <span className="flex items-center gap-1.5 text-[13px] text-warning-text">
              <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
              {requires}
            </span>
          ) : null}
        </div>
      </div>
      <ExtensionStatusLine
        status={status}
        live={reading?.live}
        className="col-start-1 row-start-2 md:col-start-2 md:row-start-1"
      />
      <div className="col-start-2 row-span-2 row-start-1 flex justify-end md:col-start-3 md:row-span-1">
        <ExtensionControl
          view={view}
          name={name}
          toggler={toggler}
          onOpen={() => {
            onOpen("setup")
          }}
          describedBy={hintId}
        />
      </div>
    </li>
  )
}

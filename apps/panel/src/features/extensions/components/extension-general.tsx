import { Check, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { ExtensionView } from "../state"
import { useRequiresText } from "../text"

const P = "extensions.page"

/** Neler yapar: what the entry is in a few concrete sentences, then what it does in a short list. */
export function ExtensionAbout({ view }: { view: ExtensionView }) {
  const { t } = useTranslation()
  const id = view.entry.id
  const does = t(`extensions.about.${id}.does`, { returnObjects: true }) as unknown
  const list = Array.isArray(does) ? (does as string[]) : []
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-sm leading-relaxed text-foreground/85">
        {t(`extensions.about.${id}.text`)}
      </p>
      {list.length > 0 ? (
        <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {list.map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-sm">
              <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              {item}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/** What it needs first (another entry, the package, the owner's hand): over everything else, or nothing. */
export function ExtensionNeeds({ view }: { view: ExtensionView }) {
  const { t } = useTranslation()
  const requiresText = useRequiresText()
  const { reading, lock, status } = view
  const needs = [
    requiresText(reading?.requires),
    lock ? t(`extensions.lock.${lock}`) : null,
    status === "not_in_package" ? t(`${P}.needsPackage`) : null,
  ].filter((each): each is string => Boolean(each))
  if (needs.length === 0) {
    return null
  }
  return (
    <ul
      aria-label={t(`${P}.needs`)}
      className="flex flex-col gap-1.5 rounded-lg border border-warning/40 bg-warning/5 px-4 py-3"
    >
      {needs.map((item) => (
        <li key={item} className="flex items-start gap-2.5 text-sm text-warning-text">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {item}
        </li>
      ))}
    </ul>
  )
}

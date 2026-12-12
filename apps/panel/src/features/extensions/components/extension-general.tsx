import { Check, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import type { ExtensionView } from "../state"
import { useRequiresText } from "../text"

const P = "extensions.page"

/**
 * Genel: what the entry is in a few concrete sentences, what it does in a
 * short list, and what it needs first (another entry, the package, the
 * owner's hand).
 */
export function ExtensionGeneral({ view }: { view: ExtensionView }) {
  const { t } = useTranslation()
  const requiresText = useRequiresText()
  const { entry, reading, lock, status } = view
  const does = t(`extensions.about.${entry.id}.does`, { returnObjects: true }) as unknown
  const list = Array.isArray(does) ? (does as string[]) : []
  const needs = [
    requiresText(reading?.requires),
    lock ? t(`extensions.lock.${lock}`) : null,
    status === "not_in_package" ? t(`${P}.needsPackage`) : null,
  ].filter((each): each is string => Boolean(each))
  return (
    <div className="flex max-w-prose flex-col gap-6">
      <p className="text-[15px] leading-relaxed text-foreground/90">
        {t(`extensions.about.${entry.id}.text`)}
      </p>
      {list.length > 0 ? (
        <section aria-labelledby="extension-does" className="flex flex-col gap-2.5">
          <h2 id="extension-does" className="text-sm font-semibold">
            {t(`${P}.does`)}
          </h2>
          <ul className="flex flex-col gap-2">
            {list.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm">
                <Check
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />
                {item}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {needs.length > 0 ? (
        <section aria-labelledby="extension-needs" className="flex flex-col gap-2.5">
          <h2 id="extension-needs" className="text-sm font-semibold">
            {t(`${P}.needs`)}
          </h2>
          <ul className="flex flex-col gap-2">
            {needs.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm text-warning-text">
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {item}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

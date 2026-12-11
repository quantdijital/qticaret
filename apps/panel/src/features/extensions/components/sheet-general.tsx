import { useTranslation } from "react-i18next"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import { OWNER_ONLY_FLAGS } from "@/features/settings/api/features"
import type { ExtensionFacts, Fact } from "../facts"
import { line } from "../facts"
import { AUTOMATION_SWITCHES } from "../readers"
import { RELATED } from "../registry"
import type { ExtensionView } from "../state"
import type { Toggler } from "../use-toggle"
import { ExtensionControl } from "./extension-control"
import { useLineText } from "../text"
import { ExtensionStatusLine } from "./extension-status"
import { SheetHistory } from "./sheet-history"

/** The strip's facts: the reading's own, else what every switch has (state, who, package). */
function stripOf(view: ExtensionView): Fact[] {
  const own = view.reading?.strip ?? []
  if (own.length > 0) {
    return own.slice(0, 3)
  }
  const { entry, reading, status } = view
  const facts: Fact[] = []
  if (reading?.live) {
    facts.push({ label: "state", value: reading.live })
  }
  if (entry.flag) {
    facts.push({
      label: "who",
      value: line(OWNER_ONLY_FLAGS.includes(entry.flag) ? "facts.owner" : "facts.staff"),
    })
  }
  if (status === "not_in_package") {
    facts.push({ label: "package", value: line("notInPackage") })
  }
  return facts
}

function FactsStrip({ facts }: { facts: readonly Fact[] }) {
  const { t } = useTranslation()
  const text = useLineText()
  if (facts.length === 0) {
    return null
  }
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] divide-x overflow-hidden rounded-lg border">
      {facts.map((fact) => (
        <div key={fact.label} className="flex min-w-0 flex-col gap-0.5 px-3.5 py-2.5">
          <dt className="text-xs text-muted-foreground">{t(`extensions.facts.${fact.label}`)}</dt>
          <dd className="text-sm font-semibold break-words tabular-nums">{text(fact.value)}</dd>
        </div>
      ))}
    </dl>
  )
}

export function FactsList({ facts }: { facts: readonly Fact[] }) {
  const { t } = useTranslation()
  const text = useLineText()
  if (facts.length === 0) {
    return null
  }
  return (
    <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
      {facts.map((fact) => (
        <div key={fact.label} className="contents">
          <dt className="text-muted-foreground">{t(`extensions.facts.${fact.label}`)}</dt>
          <dd className="min-w-0 truncate">{text(fact.value)}</dd>
        </div>
      ))}
    </dl>
  )
}

const A = "settings.marketing.automations.items"

/** The ready-made automations' own switches, under "Otomatik e-postalar". */
function AutomationSwitches({ facts, toggler }: { facts: ExtensionFacts; toggler: Toggler }) {
  const { t } = useTranslation()
  const list = (facts.automations ?? []).filter((each) =>
    (AUTOMATION_SWITCHES as readonly string[]).includes(each.key)
  )
  return list.map((automation) => {
    const name = t(`${A}.${automation.key}.name`)
    const toggle = { type: "automation", key: automation.key } as const
    return (
      <li key={automation.key} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
        <span className="text-sm">{name}</span>
        <Switch
          checked={automation.enabled}
          disabled={toggler.pending(toggle)}
          aria-label={name}
          onCheckedChange={(enabled) => {
            toggler.run(toggle, enabled, name)
          }}
        />
      </li>
    )
  })
}

/**
 * The detail's Genel tab: the facts strip from the entry's own data, its
 * other facts, the switches that belong with it, its last changes.
 */
export function SheetGeneral({
  view,
  views,
  facts,
  toggler,
  onOpen,
}: {
  view: ExtensionView
  views: readonly ExtensionView[]
  facts: ExtensionFacts
  toggler: Toggler
  onOpen: (id: string) => void
}) {
  const { t } = useTranslation()
  const related = (RELATED[view.entry.id] ?? []).flatMap((id) => {
    const other = views.find((each) => each.entry.id === id)
    return other ? [other] : []
  })
  const automations = view.entry.id === "automations"
  return (
    <div className="flex flex-col gap-5">
      <FactsStrip facts={stripOf(view)} />
      <FactsList facts={view.reading?.details ?? []} />
      {related.length > 0 || automations ? (
        <section className="flex flex-col gap-2" aria-labelledby="extension-related">
          <h3 id="extension-related" className="text-sm font-semibold">
            {t("extensions.sheet.related")}
          </h3>
          <ul className="divide-y rounded-lg border">
            {automations ? <AutomationSwitches facts={facts} toggler={toggler} /> : null}
            {related.map((other) => {
              const name = t(`extensions.items.${other.entry.id}.name`)
              return (
                <li
                  key={other.entry.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm">{name}</span>
                    <ExtensionStatusLine
                      status={other.status}
                      live={other.reading?.live}
                      className="text-xs"
                    />
                  </span>
                  <ExtensionControl
                    view={other}
                    name={name}
                    toggler={toggler}
                    onOpen={() => {
                      onOpen(other.entry.id)
                    }}
                  />
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      {view.entry.audit ? <SheetHistory resource={view.entry.audit} /> : null}
    </div>
  )
}

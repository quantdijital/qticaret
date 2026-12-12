import { getRouteApi } from "@tanstack/react-router"
import { useEffect, useId } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { EmptyState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { ExtensionActions } from "../components/extension-actions"
import { ExtensionAbout, ExtensionNeeds } from "../components/extension-general"
import { ExtensionHeader } from "../components/extension-header"
import { ExtensionActivity, useHasActivity } from "../components/extension-history"
import { ExtensionRelated } from "../components/extension-related"
import { ExtensionSetup } from "../components/extension-setup"
import { extensionById } from "../registry"
import type { ExtensionView } from "../state"
import { setupOf } from "../setup/setup-of"
import { useExtensions } from "../use-extensions"
import { useToggle } from "../use-toggle"

const route = getRouteApi("/_auth/extensions/$id")
const P = "extensions.page"

/** Where each part starts on the page; `?part=` scrolls to it. */
const SECTION_ID = { setup: "extension-setup", activity: "extension-activity" } as const

/** Kurulum while a service waits to be connected, Ayarlar once it runs or for anything else. */
const setupLabel = (view: ExtensionView) =>
  view.entry.kind === "connect" && view.status !== "on" ? `${P}.tabs.setup` : `${P}.tabs.settings`

/** Scrolls to a part and puts the keyboard on its first field. */
function goTo(id: string) {
  const target = document.getElementById(id)
  if (!target) {
    return
  }
  target.scrollIntoView({ block: "start", behavior: "smooth" })
  target.querySelector<HTMLElement>("input, textarea, select, button[role=switch]")?.focus({
    preventScroll: true,
  })
}

/** One part of the page: a small label over its content, apart from the next by space and a rule. */
function Section({
  id,
  label,
  action,
  children,
}: {
  id?: string
  label: string
  action?: ReactNode
  children: ReactNode
}) {
  const heading = `${useId()}-label`
  return (
    <section
      id={id}
      aria-labelledby={heading}
      className="flex scroll-mt-24 flex-col gap-4 border-t pt-8 first:border-t-0 first:pt-0"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={heading} className="text-[13px] font-medium text-muted-foreground">
          {label}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/**
 * An entry's own page as one calm column (the owner, 2026-12-12: no
 * parts left, right, above and below; no small tabs): the head, then
 * Kurulum or Ayarlar (its own form), Neler yapar, Etkinlik (the last five
 * and "Tümü"), and a line of the entries that go with it.
 */
export function ExtensionPage() {
  const { t } = useTranslation()
  const { id } = route.useParams()
  const { part } = route.useSearch()
  const entry = extensionById(id)
  const { views, facts, ready } = useExtensions()
  const toggler = useToggle(facts)
  const view = views.find((each) => each.entry.id === id)
  const row = facts.overview?.find((each) => each.id === (entry.credential ?? entry.id))
  const hasActivity = useHasActivity(entry.audit, row)
  const name = t(`extensions.items.${id}.name`)
  const shown = view !== undefined

  useEffect(() => {
    if (shown && (part === "setup" || part === "activity")) {
      document.getElementById(SECTION_ID[part])?.scrollIntoView({ block: "start" })
    }
  }, [part, shown])

  if (!view) {
    return (
      <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5">
        <PageHeader title={name} back={{ to: "/extensions", label: t("extensions.title") }} />
        {ready ? <EmptyState text={t(`${P}.notOffered`)} /> : <LoadingRows rows={6} />}
      </div>
    )
  }

  const form = setupOf(id)
  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-8">
      <ExtensionHeader
        view={view}
        name={name}
        action={
          <ExtensionActions
            view={view}
            name={name}
            toggler={toggler}
            // The form is on the page: "Bağla" and "Tamamla" lead to it, "Yönet" would repeat it
            hasSetup={form !== null && view.control !== "manage"}
            onSetup={() => {
              goTo(SECTION_ID.setup)
            }}
          />
        }
      />
      <ExtensionNeeds view={view} />
      <div className="flex flex-col gap-10">
        {form ? (
          <Section id={SECTION_ID.setup} label={t(setupLabel(view))}>
            <ExtensionSetup view={view} form={form} />
          </Section>
        ) : null}
        <Section label={t(`${P}.does`)}>
          <ExtensionAbout view={view} />
        </Section>
        {hasActivity ? (
          <Section id={SECTION_ID.activity} label={t(`${P}.tabs.activity`)}>
            <ExtensionActivity audit={entry.audit} row={row} />
          </Section>
        ) : null}
      </div>
      <ExtensionRelated view={view} views={views} />
      {toggler.confirm}
    </div>
  )
}

import { getRouteApi } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { useOpenPart } from "@qticaret/admin-ui/hooks/use-open-part"
import { PageHeader } from "@qticaret/admin-ui/patterns/page-header"
import { PageTabs } from "@qticaret/admin-ui/patterns/page-tabs"
import { EmptyState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { ExtensionActions } from "../components/extension-actions"
import { ExtensionAside } from "../components/extension-aside"
import { ExtensionGeneral } from "../components/extension-general"
import { ExtensionActivity, useHasActivity } from "../components/extension-history"
import { ExtensionMark } from "../components/extension-mark"
import { ExtensionSetup } from "../components/extension-setup"
import { ExtensionStatusLine } from "../components/extension-status"
import { extensionById } from "../registry"
import type { ExtensionView } from "../state"
import { setupOf } from "../setup/setup-of"
import { useExtensions } from "../use-extensions"
import { useToggle } from "../use-toggle"

const route = getRouteApi("/_auth/extensions/$id")
const P = "extensions.page"

/** Kurulum while a service waits to be connected, Ayarlar once it runs or for anything else. */
const setupLabel = (view: ExtensionView) =>
  view.entry.kind === "connect" && view.status !== "on" ? `${P}.tabs.setup` : `${P}.tabs.settings`

/**
 * An entry's own page, as an app's page in a marketplace: its mark, name,
 * maker and state with the one action it needs on top; Genel (what it is
 * and does), Kurulum or Ayarlar (the very form its settings screen held)
 * and Etkinlik (its changes and the provider's failed calls) as tabs; its
 * facts and the entries that go with it in a column beside.
 */
export function ExtensionPage() {
  const { t } = useTranslation()
  const { id } = route.useParams()
  const { part } = route.useSearch()
  const entry = extensionById(id)
  const { views, facts, ready } = useExtensions()
  const toggler = useToggle(facts)
  const openPart = useOpenPart()
  const view = views.find((each) => each.entry.id === id)
  const row = facts.overview?.find((each) => each.id === (entry.credential ?? entry.id))
  const hasActivity = useHasActivity(entry.audit, row)
  const name = t(`extensions.items.${id}.name`)
  const back = { to: "/extensions", label: t("extensions.title") }

  if (!view) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title={name} back={back} />
        {ready ? <EmptyState text={t(`${P}.notOffered`)} /> : <LoadingRows rows={6} />}
      </div>
    )
  }

  const form = setupOf(id)
  const tabs = [
    { key: "general", label: t(`${P}.tabs.general`), content: <ExtensionGeneral view={view} /> },
    ...(form
      ? [
          {
            key: "setup",
            label: t(setupLabel(view)),
            content: <ExtensionSetup view={view} form={form} />,
          },
        ]
      : []),
    ...(hasActivity
      ? [
          {
            key: "activity",
            label: t(`${P}.tabs.activity`),
            content: <ExtensionActivity audit={entry.audit} row={row} />,
          },
        ]
      : []),
  ]
  const maker = t(`extensions.about.${id}.by`, { defaultValue: t(`${P}.builtIn`) })

  const byline = `${t(`extensions.categories.${entry.category}`)} · ${maker}`

  return (
    <div className="flex flex-col gap-6">
      {/* A phone's header is the top bar: the mark and maker stand here instead */}
      {entry.mark ? (
        <div className="flex items-center gap-3 sm:hidden">
          <ExtensionMark mark={entry.mark} size="card" />
          <span className="text-[13px] text-muted-foreground">{byline}</span>
        </div>
      ) : null}
      <div className="flex items-start gap-4">
        {entry.mark ? (
          <ExtensionMark mark={entry.mark} size="head" className="mt-8 hidden sm:grid" />
        ) : null}
        <div className="min-w-0 flex-1">
          <PageHeader
            title={name}
            back={back}
            description={byline}
            meta={
              view.status === "tool" ? undefined : (
                <ExtensionStatusLine status={view.status} live={view.reading?.live} />
              )
            }
            action={
              <ExtensionActions
                view={view}
                name={name}
                toggler={toggler}
                // On Kurulum already: its form is the action
                hasSetup={form !== null && part !== "setup"}
                onSetup={() => {
                  void openPart("setup")
                }}
              />
            }
          />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          {tabs.length > 1 ? (
            <PageTabs tabs={tabs} label={name} />
          ) : (
            <ExtensionGeneral view={view} />
          )}
        </div>
        <ExtensionAside view={view} views={views} />
      </div>
      {toggler.confirm}
    </div>
  )
}

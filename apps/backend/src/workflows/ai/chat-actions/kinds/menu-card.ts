import type { AssistantLocale } from "../../../../lib/ai/assistant/tools/types"
import { columnOf, label, sentence, warning } from "../../../../lib/ai/chat/actions/texts"
import type { ActionPreview } from "../../../../lib/ai/chat/actions/types"
import type { Applied } from "./menu-apply"
import { linesOf } from "./menu-ops"
import type { MenuState } from "./menu-ops"
import { externalHosts } from "./menu-target"

/**
 * `menus.edit`'s card (adr/0093 Ek 2026-12-06; PR #701 security review
 * C1): every row names where its link goes, the menu after it is listed
 * with every target, and a link this action adds off the shop's own hosts
 * puts its host in the summary, in `external_link` and in a warning the
 * panel asks a second time for (`secondConfirmOf`).
 */

export const LOCATION_WORDS = {
  main: { tr: "Ana menü", en: "Main menu" },
  top: { tr: "Üst bağlantılar", en: "Top links" },
  footer: { tr: "Alt bilgi", en: "Footer" },
} as const

export function menuCard(
  before: MenuState,
  applied: Applied,
  locale: AssistantLocale,
  own: ReadonlySet<string>
): ActionPreview {
  const hosts = externalHosts(applied.added, own)
  const external = hosts.length === 0 ? null : { host: hosts.join(", ") }
  const summary = sentence(
    {
      tr: "“{m}” menüsünde {n} değişiklik yapılacak; vitrinde hemen görünür.",
      en: "{n} changes will be made to the menu “{m}”; they show at once.",
    },
    locale,
    { m: before.title, n: applied.rows.length }
  )
  return {
    summary:
      external === null
        ? summary
        : `${summary} ${sentence({ tr: "Dış bağlantı: {h}.", en: "External link: {h}." }, locale, {
            h: external.host,
          })}`,
    fields: [
      {
        label: label("menu", locale),
        value: `${before.title} · ${LOCATION_WORDS[before.location][locale]}`,
      },
    ],
    table: {
      columns: [
        columnOf("link", "text", locale),
        columnOf("target", "text", locale),
        columnOf("before", "text", locale),
        columnOf("after", "text", locale),
        columnOf("state", "text", locale),
      ],
      rows: applied.rows.map((row) => ({ ...row })),
    },
    counts: {
      targets: applied.rows.length,
      changed: applied.rows.length,
      unchanged: 0,
      skipped: 0,
    },
    warnings: [
      ...(external === null ? [] : [warning("external_link", locale)]),
      warning("live_now", locale),
    ],
    body: linesOf(applied.after, locale, own),
    reversible: true,
    screen: "menus",
    target: { type: "menu", id: before.id },
    external_link: external,
  }
}

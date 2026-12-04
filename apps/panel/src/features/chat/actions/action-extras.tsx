import { Link } from "@tanstack/react-router"
import { ExternalLink, SquareArrowOutUpRight } from "lucide-react"
import { useState } from "react"
import type { ComponentProps } from "react"
import { useTranslation } from "react-i18next"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { Button } from "@qticaret/admin-ui/ui/button"
import { ScreenChip } from "@/features/assistant/screen-chip"
import type { ActionBlock, ActionTargetType, Column, Row } from "../api/types"
import { LINE_WRAP, RESULT_LINES, externalTargetsOf } from "./action-kinds"
import { ActionRowsDialog, ActionRowsTable } from "./action-rows"

/**
 * The parts a few kinds add to the general card (adr/0093 Ek 2026-12-06):
 * a link off the shop drawn apart (`menus.edit`), what a run wrote
 * (`seo.fill_missing`), the record a draft opens in, and the way to the
 * subscription when the shop is restricted. Each draws nothing when its
 * field is absent, so a card from an older or newer server keeps its
 * general look.
 */

/** "Dış bağlantı: ornek.com — mağazanızın dışına gider", above the card. */
export function ExternalLinkStrip({ action }: { action: ActionBlock }) {
  const { t } = useTranslation()
  const host = action.external_link?.host
  if (host === undefined) {
    return null
  }
  return (
    <p
      role="note"
      data-external-link=""
      className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm leading-6 font-medium text-warning-text"
    >
      <ExternalLink aria-hidden="true" className="mt-1 size-4 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {t("ai.chat.action.externalLink", { host })}
      </span>
    </p>
  )
}

/**
 * What the second window adds under its question: the server's warnings
 * and every address off the shop in full, so the person approves the very
 * address, not its host alone.
 */
export function SecondConfirmDetail({
  action,
  question,
}: {
  action: ActionBlock
  /** The second question itself, when the window's own text is another. */
  question?: string | null
}) {
  const { t } = useTranslation()
  const external = externalTargetsOf(action)
  return (
    <div className="flex flex-col gap-2">
      {question ? <p className="text-sm leading-6 text-pretty">{question}</p> : null}
      {action.warnings.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm text-warning-text">
          {action.warnings.map((warning) => (
            <li key={warning.code}>{warning.text}</li>
          ))}
        </ul>
      ) : null}
      {action.external_link ? (
        <div className="flex flex-col gap-1 rounded-md border border-warning/40 bg-warning-soft p-2 text-sm">
          <p className="font-medium text-warning-text">
            {t("ai.chat.action.externalLink", { host: action.external_link.host })}
          </p>
          {external.length > 0 ? (
            <ul aria-label={t("ai.chat.action.externalAddresses")} className="flex flex-col gap-1">
              {external.map((address) => (
                <li key={address} data-external-address="" className="[overflow-wrap:anywhere]">
                  {address}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

const LINE_COLUMNS = (t: (key: string) => string): Column[] => [
  { key: "record", label: t("ai.chat.action.lines.record"), format: "text" },
  { key: "field", label: t("ai.chat.action.lines.field"), format: "text" },
  { key: "text", label: t("ai.chat.action.lines.text"), format: "text" },
]

/**
 * What a run wrote that no one read before (`seo.fill_missing`): the
 * written and skipped counts, the first texts, "Tümünü gör" for the rest
 * (`rows?part=result`). Nothing when the result carries no lines.
 */
export function OutcomeLines({ action }: { action: ActionBlock }) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const result = action.result
  if (result?.lines === undefined) {
    return null
  }
  const lines = result.lines.slice(0, RESULT_LINES)
  const total = Math.max(result.lines_total ?? 0, result.lines.length)
  const title = t("ai.chat.action.lines.title")
  return (
    <div data-outcome-lines="" className="flex min-w-0 flex-col gap-2">
      <p className="flex items-start gap-2 text-sm leading-6">
        <AiSparkle className="mt-1" />
        <span>
          {t("ai.chat.action.lines.written", {
            count: result.changed,
            n: formatCount(result.changed),
          })}
          {result.failed > 0
            ? ` ${t("ai.chat.action.lines.skipped", { count: result.failed, n: formatCount(result.failed) })}`
            : null}
        </span>
      </p>
      {lines.length > 0 ? (
        <div className="overflow-hidden rounded-md border">
          <ActionRowsTable
            label={title}
            columns={LINE_COLUMNS(t)}
            rows={lines.map((line): Row => ({ ...line }))}
            wrap={LINE_WRAP}
          />
        </div>
      ) : null}
      {total > lines.length ? (
        <>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => {
              setAll(true)
            }}
          >
            {t("ai.chat.action.seeAll", { count: total })}
          </Button>
          <ActionRowsDialog
            open={all}
            onOpenChange={setAll}
            actionId={action.action_id}
            title={title}
            total={total}
            part="result"
          />
        </>
      ) : null}
    </div>
  )
}

/** The words of a target's button: a draft opens, a record shows. */
const TARGET_WORDS: Readonly<Record<ActionTargetType, string>> = {
  campaign: "openDraft",
  content: "openDraft",
  promotion: "openPromotion",
  menu: "openMenu",
  product: "openProduct",
  order: "openOrder",
}

type AnchorProps = Omit<ComponentProps<"a">, "href" | "target"> & {
  record: NonNullable<ActionBlock["target"]>
}

/** The record's own screen by its type (the button's props passed on). */
function TargetAnchor({ record: target, ...rest }: AnchorProps) {
  const params = { id: target.id }
  switch (target.type) {
    case "campaign":
      return <Link {...rest} to="/bulk-messages/$id" params={params} />
    case "content":
      return <Link {...rest} to="/content/$id" params={params} />
    case "promotion":
      return <Link {...rest} to="/promotions/$id" params={params} />
    case "product":
      return <Link {...rest} to="/products/$id" params={params} />
    case "order":
      return <Link {...rest} to="/orders/$id" params={params} />
    case "menu":
      return <Link {...rest} to="/storefront/menus" search={{ menu: target.id }} />
  }
}

/**
 * "Taslağı aç", "Menüyü aç": the record the change made or touched, opened
 * on its own screen. The address is built here from the type and id the
 * server kept, never from a reply.
 */
export function TargetLink({ action }: { action: ActionBlock }) {
  const { t } = useTranslation()
  const target = action.target
  if (target === null) {
    return null
  }
  return (
    <Button asChild variant="outline" size="sm">
      <TargetAnchor record={target} data-action-target={target.type}>
        <SquareArrowOutUpRight aria-hidden="true" />
        {t(`ai.chat.action.${TARGET_WORDS[target.type]}`)}
      </TargetAnchor>
    </Button>
  )
}

// The codes a run stops on for the shop's plan or credits, and the screen that tells more
const WHERE: Readonly<Record<string, string>> = {
  "plan.restricted": "settings.subscription",
  "plan.restricted_suspended": "settings.subscription",
  "ai.action_ai_quota": "settings.subscription",
  "ai.credits_exhausted": "settings.ai",
  "ai.credits_daily_cap": "settings.ai",
  "ai.daily_limit_reached": "settings.ai",
}

/** A run stopped by the shop's plan or its credits: the screen where that is seen. */
export function PlanRestricted({ action }: { action: ActionBlock }) {
  const code = action.error?.code
  const screen = code === undefined ? undefined : WHERE[code]
  return screen === undefined ? null : <ScreenChip screenKey={screen} className="mx-0 self-start" />
}

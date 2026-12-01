import { useQuery } from "@tanstack/react-query"
import type { UseQueryResult } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { useWatch } from "react-hook-form"
import type { UseFormReturn } from "react-hook-form"
import { draftRenderQuery } from "@/features/bulk-messages/api/bulk-messages"
import type { DraftRender } from "@/features/bulk-messages/api/types"
import type { CampaignLocale, EditorValues } from "@/features/bulk-messages/form"
import { blockProblem, isDesign } from "./model"
import type { EmailDesign } from "./model"

/** How long typing must rest before the draft is rendered: a word at a time asks once. */
export const LIVE_RENDER_DELAY_MS = 700

const orNull = (text: string) => (text.trim() === "" ? null : text.trim())

/** Whether every block is whole: a button without its words would be refused. */
export const designReady = (design: EmailDesign | null): design is EmailDesign =>
  design?.blocks.every((block) => blockProblem(block) === null) ?? false

/**
 * The design as the canvas asks for it: an unfinished block (a heading
 * without words) a spacer under its own id, so the rest is drawn and the
 * block keeps its place to click while it is being written.
 */
export const previewDesign = (design: EmailDesign): EmailDesign => ({
  ...design,
  blocks: design.blocks.map((block) =>
    blockProblem(block) === null ? block : { kind: "spacer", id: block.id, size: "l" }
  ),
})

/**
 * What to ask the server for, once the typing rests: `content` (the
 * request's body as JSON, null while it cannot be asked) as it was
 * `LIVE_RENDER_DELAY_MS` after its last change.
 */
export function useRestingContent(content: string | null): string | null {
  const [asked, setAsked] = useState<string | null>(content)
  useEffect(() => {
    if (content === null) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      setAsked(content)
    }, LIVE_RENDER_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [content])
  return asked
}

/**
 * A block e-mail as typed, rendered by the server (docs/27 M3): the
 * campaign's and the order e-mails' editors share it and its card.
 */
export interface LiveRenderState {
  /** Whether the e-mail is a block one at all: the preview card follows this state then. */
  active: boolean
  query: UseQueryResult<DraftRender>
  /** What is shown is not yet what is typed. */
  stale: boolean
}

export const liveState = (
  active: boolean,
  content: string | null,
  asked: string | null,
  query: UseQueryResult<DraftRender>
): LiveRenderState => ({
  active,
  query,
  stale: asked !== content || query.isPlaceholderData || query.isFetching,
})

/**
 * The campaign's block e-mail as typed, with its subject and preview line,
 * in the language being written (docs/27 M3): an unfinished block is
 * drawn as a gap (`previewDesign`). The server budgets it per
 * person; the last answer stays on screen while the next one comes.
 */
export function useLiveRender(
  id: string,
  form: UseFormReturn<EditorValues>,
  locale: CampaignLocale = "tr"
): LiveRenderState {
  const en = locale === "en"
  const [trSubject, trPreheader, trBody, english] = useWatch({
    control: form.control,
    name: ["subject", "preheader", "body", "translations.en"],
  })
  const { subject, preheader, body } = en
    ? english
    : { subject: trSubject, preheader: trPreheader, body: trBody }
  const design = isDesign(body) ? body : null
  // The English goes with its language: its footer and way out are written in it
  const content = design
    ? JSON.stringify({
        subject: orNull(subject),
        preheader: orNull(preheader),
        body: previewDesign(design),
        ...(en ? { locale } : {}),
      })
    : null
  const asked = useRestingContent(content)
  const query = useQuery({
    ...draftRenderQuery(id, asked ?? ""),
    enabled: design !== null && asked !== null,
  })
  return liveState(design !== null, content, asked, query)
}

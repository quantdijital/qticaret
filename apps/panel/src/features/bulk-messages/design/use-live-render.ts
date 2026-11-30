import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { useWatch } from "react-hook-form"
import type { UseFormReturn } from "react-hook-form"
import { draftRenderQuery } from "@/features/bulk-messages/api/bulk-messages"
import type { EditorValues } from "@/features/bulk-messages/form"
import { blockProblem, isDesign } from "./model"

/** How long typing must rest before the draft is rendered: a word at a time asks once. */
export const LIVE_RENDER_DELAY_MS = 700

const orNull = (text: string) => (text.trim() === "" ? null : text.trim())

/**
 * The block e-mail as typed, rendered by the server (docs/27 M3): the
 * draft is asked once it rests, never while a block is unfinished (a
 * button without its words would be refused). The server budgets it per
 * person; the last answer stays on screen while the next one comes.
 */
export function useLiveRender(id: string, form: UseFormReturn<EditorValues>) {
  const [subject, preheader, body] = useWatch({
    control: form.control,
    name: ["subject", "preheader", "body"],
  })
  const design = isDesign(body) ? body : null
  const ready = design?.blocks.every((block) => blockProblem(block) === null) ?? false
  const content = ready
    ? JSON.stringify({ subject: orNull(subject), preheader: orNull(preheader), body: design })
    : null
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
  const query = useQuery({
    ...draftRenderQuery(id, asked ?? ""),
    enabled: design !== null && asked !== null,
  })
  return {
    /** Whether the e-mail is a block one at all: the preview card follows this state then. */
    active: design !== null,
    query,
    /** What is shown is not yet what is typed. */
    stale: asked !== content || query.isPlaceholderData || query.isFetching,
  }
}

export type LiveRenderState = ReturnType<typeof useLiveRender>

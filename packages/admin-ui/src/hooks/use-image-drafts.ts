import { useCallback, useEffect, useRef, useState } from "react"

/**
 * Images picked for a message before it is sent (a support request's,
 * adr/0061 Ek "Destek talepleri"): each uploaded at once, shown from the
 * file itself while it goes, and kept by the id the upload answered. The
 * rules here only save a pointless upload: the server decides by the
 * file's bytes, whatever the browser says its type is.
 */

export interface ImageDraft {
  key: string
  name: string
  /** The file's own picture (an object URL), or "" where the browser makes none. */
  preview: string
  status: "uploading" | "ready" | "failed"
  /** The upload's id, once it answered. */
  id: string | null
  /** Why the upload failed, in words. */
  error: string | null
}

export interface ImageDraftRules {
  /** At most this many on one message. */
  max: number
  maxBytes: number
  /** The media types offered (the server checks the bytes again). */
  types: readonly string[]
}

export type ImageDraftProblem = "type" | "size" | "count"

interface Options {
  rules: ImageDraftRules
  upload: (file: File) => Promise<{ id: string }>
  /** A file left out before it was sent, and why. */
  onProblem: (problem: ImageDraftProblem, name: string) => void
  /** A failed upload's words. */
  describeError: (error: unknown) => string
}

const previewOf = (file: File): string =>
  typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : ""

const release = (draft: ImageDraft) => {
  if (draft.preview !== "" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(draft.preview)
  }
}

let counter = 0

export function useImageDrafts({ rules, upload, onProblem, describeError }: Options) {
  const [drafts, setDrafts] = useState<ImageDraft[]>([])
  const live = useRef<ImageDraft[]>([])
  useEffect(() => {
    live.current = drafts
  }, [drafts])

  // The pictures go with the page
  useEffect(
    () => () => {
      live.current.forEach(release)
    },
    []
  )

  const patch = useCallback((key: string, change: Partial<ImageDraft>) => {
    setDrafts((list) => list.map((one) => (one.key === key ? { ...one, ...change } : one)))
  }, [])

  const add = useCallback(
    (files: readonly File[]) => {
      let room = rules.max - live.current.length
      const added: ImageDraft[] = []
      for (const file of files) {
        if (!rules.types.includes(file.type)) {
          onProblem("type", file.name)
          continue
        }
        if (file.size > rules.maxBytes) {
          onProblem("size", file.name)
          continue
        }
        if (room <= 0) {
          onProblem("count", file.name)
          break
        }
        room -= 1
        counter += 1
        const draft: ImageDraft = {
          key: `img-${String(counter)}`,
          name: file.name,
          preview: previewOf(file),
          status: "uploading",
          id: null,
          error: null,
        }
        added.push(draft)
        upload(file).then(
          ({ id }) => {
            patch(draft.key, { status: "ready", id })
          },
          (error: unknown) => {
            patch(draft.key, { status: "failed", error: describeError(error) })
          }
        )
      }
      if (added.length > 0) {
        setDrafts((list) => [...list, ...added])
      }
    },
    [rules, upload, onProblem, describeError, patch]
  )

  const remove = useCallback((key: string) => {
    setDrafts((list) => {
      list.filter((one) => one.key === key).forEach(release)
      return list.filter((one) => one.key !== key)
    })
  }, [])

  const clear = useCallback(() => {
    setDrafts((list) => {
      list.forEach(release)
      return []
    })
  }, [])

  return {
    drafts,
    add,
    remove,
    clear,
    /** The sent images' ids, in the order they were picked. */
    ids: drafts.flatMap((one) => (one.status === "ready" && one.id ? [one.id] : [])),
    uploading: drafts.some((one) => one.status === "uploading"),
    failed: drafts.some((one) => one.status === "failed"),
  }
}

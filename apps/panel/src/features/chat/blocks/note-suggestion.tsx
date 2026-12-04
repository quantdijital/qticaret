import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Check, Loader2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { Button } from "@qticaret/admin-ui/ui/button"
import { useCurrentUser } from "@/features/auth/api/me"
import { useCan } from "@/features/auth/api/staff"
import { aiNotesQuery, useShopNoteWrite } from "@/features/settings/api/ai-notes"
import { errorText } from "@/lib/errors"

const N = "ai.chat.note"

/** The texts turned down here ("Hayır"), kept in the browser: the card stays away on a reload. */
const DECLINED_KEY = "qticaret.ai.note-declined"
// One list per person (PR #703 review): on a shared browser one's "Hayır" is not another's
const declinedKey = (userId: string): string => `${DECLINED_KEY}.${userId}`
const DECLINED_MAX = 50

const same = (a: string, b: string): boolean =>
  a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim()

function declinedTexts(userId: string): string[] {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(declinedKey(userId)) ?? "[]")
    return Array.isArray(kept)
      ? kept.filter((each): each is string => typeof each === "string")
      : []
  } catch {
    return []
  }
}

function decline(userId: string, text: string): void {
  try {
    const kept = [text, ...declinedTexts(userId).filter((each) => !same(each, text))]
    window.localStorage.setItem(declinedKey(userId), JSON.stringify(kept.slice(0, DECLINED_MAX)))
  } catch {
    // A browser that keeps nothing: the card goes for this visit only
  }
}

/**
 * "Bunu mağaza notlarına ekleyeyim mi?" (adr/0093 Ek 2026-12-06): a lasting
 * rule the reply offers to keep. One line: the note, "Kaydet" and "Hayır".
 * Nothing is kept until "Kaydet" (`POST /admin/ai/notes`, as the
 * assistant's); the server checks the text again (personal data, the
 * limits) and its refusal reads here. Saved, or already among the notes
 * (a reload), it reads "Not kaydedildi" and cannot be saved twice. The
 * server sends it to an owner or an admin alone; the panel asks too.
 */
export function NoteSuggestionView({ text }: { text: string }) {
  const { t } = useTranslation()
  const mayWrite = useCan("settings")
  const notes = useQuery({ ...aiNotesQuery(), enabled: mayWrite })
  const { add } = useShopNoteWrite()
  const userId = useCurrentUser()?.id ?? ""
  const [declinedHere, setDeclined] = useState(false)
  const declined = declinedHere || declinedTexts(userId).some((each) => same(each, text))
  const [savedHere, setSavedHere] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  if (!mayWrite || declined) {
    return null
  }
  const saved = savedHere || (notes.data?.notes ?? []).some((note) => same(note.text, text))
  const open = (
    <Link to="/settings/ai" className="font-medium text-primary-text hover:underline">
      {t(`${N}.open`)}
    </Link>
  )

  const save = () => {
    if (add.isPending || saved) {
      return
    }
    setFailure(null)
    add.mutate(
      { text, source: "assistant" },
      {
        onSuccess: () => {
          setSavedHere(true)
        },
        onError: (error) => {
          setFailure(errorText(t, error))
        },
      }
    )
  }

  return (
    <section
      aria-label={t(`${N}.label`)}
      data-note-suggestion=""
      className="flex flex-col gap-2 rounded-lg border bg-card px-3 py-2.5 text-sm"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <AiSparkle className="size-4 shrink-0" />
        <p className="min-w-0 flex-1 leading-6">
          <span className="text-muted-foreground">{t(`${N}.question`)} </span>
          <q className="font-medium break-words">{text}</q>
        </p>
        {saved ? (
          <p role="status" className="flex items-center gap-1.5 text-sm leading-6">
            <Check aria-hidden="true" className="size-4 text-success-text" />
            {t(`${N}.saved`)}
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            {open}
          </p>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="cancel"
              disabled={add.isPending}
              onClick={() => {
                decline(userId, text)
                setDeclined(true)
              }}
            >
              {t(`${N}.decline`)}
            </Button>
            <Button type="button" size="sm" disabled={add.isPending} onClick={save}>
              {add.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {t(`${N}.save`)}
            </Button>
          </div>
        )}
      </div>
      {failure !== null && !saved ? (
        <p role="alert" className="text-sm leading-6 text-destructive-text">
          {failure} {open}
        </p>
      ) : null}
    </section>
  )
}

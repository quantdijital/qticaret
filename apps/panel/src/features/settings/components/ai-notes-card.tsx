import { useQuery } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatCount } from "@qticaret/admin-ui/lib/format"
import {
  NOTE_LIMITS,
  aiNotesQuery,
  aiNotesSettingsQuery,
  noteLength,
  useSaveAiNotesSettings,
  useShopNoteWrite,
} from "@/features/settings/api/ai-notes"
import type { AiNotesSettings, ShopNote } from "@/features/settings/api/ai-notes"
import { useCan } from "@/features/auth/api/staff"
import { AiNoteDialog } from "@/features/settings/components/ai-note-dialog"
import { NoteRow, SwitchRow } from "@/features/settings/components/ai-note-row"
import { errorText } from "@/lib/errors"

const C = "ai.notes"

/** The examples an empty list offers; a click opens the dialog with it. */
const EXAMPLES = ["address", "shipping", "discount", "titles"] as const

type Editing = { note: ShopNote } | { text: string } | null

/**
 * Settings › Yapay zekâ: "Mağaza notları" (adr/0093 Ek 2026-12-06), the
 * shop's short notes the chat and the side assistant read on every turn.
 * One card: the notes (where each came from, who last changed it), the
 * count against the server's limits, "Not ekle", and the two switches
 * under them. Empty, it offers four example notes. The owner and admins
 * change them (`settings`); others read what the assistant is told.
 */
export function AiNotesCard() {
  const { t } = useTranslation()
  const mayChange = useCan("settings")
  const query = useQuery(aiNotesQuery())
  const settings = useQuery(aiNotesSettingsQuery()).data?.values
  const saveSettings = useSaveAiNotesSettings()
  const write = useShopNoteWrite()
  const [editing, setEditing] = useState<Editing>(null)
  const [removing, setRemoving] = useState<ShopNote | null>(null)
  const notes = query.data?.notes ?? []
  const limits = query.data?.limits ?? NOTE_LIMITS
  const chars = notes.reduce((sum, note) => sum + noteLength(note.text), 0)
  const full = notes.length >= limits.count
  const busy = write.add.isPending || write.update.isPending || write.remove.isPending

  const saveNote = async (text: string) => {
    try {
      if (editing !== null && "note" in editing) {
        await write.update.mutateAsync({ id: editing.note.id, text })
      } else {
        await write.add.mutateAsync({ text })
      }
      toast.success(t(`${C}.saved`))
      return true
    } catch (failure) {
      toast.error(errorText(t, failure))
      return false
    }
  }
  const setSwitch = (values: Partial<AiNotesSettings>) => {
    saveSettings.mutate(values, {
      onSuccess: () => toast.success(t("settings.saved")),
      onError: (failure) => toast.error(errorText(t, failure)),
    })
  }

  return (
    <SectionCard
      title={t(`${C}.title`)}
      description={t(mayChange ? `${C}.description` : `${C}.readOnly`)}
      action={
        mayChange ? (
          <Button
            size="sm"
            variant="outline"
            disabled={!query.data || full}
            title={full ? t(`${C}.full`, { max: limits.count }) : undefined}
            onClick={() => {
              setEditing({ text: "" })
            }}
          >
            <Plus />
            {t(`${C}.add`)}
          </Button>
        ) : null
      }
      flush
    >
      {query.isError ? (
        <div className="px-5 pb-4">
          <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
        </div>
      ) : !query.data ? (
        <div className="px-5 pb-4">
          <LoadingRows rows={2} />
        </div>
      ) : notes.length === 0 ? (
        <div className="flex flex-col gap-2 px-5 pb-4 text-[13px]">
          <p className="text-muted-foreground">
            {t(mayChange ? `${C}.empty` : `${C}.emptyReadOnly`)}
          </p>
          {mayChange ? (
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((key) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-auto py-1.5 text-left whitespace-normal"
                  onClick={() => {
                    setEditing({ text: t(`${C}.examples.${key}`) })
                  }}
                >
                  {t(`${C}.examples.${key}`)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <ul aria-label={t(`${C}.title`)} className="divide-y border-t">
            {notes.map((note) => (
              <NoteRow
                key={note.id}
                note={note}
                mayChange={mayChange}
                busy={busy}
                onEdit={() => {
                  setEditing({ note })
                }}
                onRemove={() => {
                  setRemoving(note)
                }}
              />
            ))}
          </ul>
          <p className="border-t px-5 py-2 text-xs text-muted-foreground tabular-nums">
            {t(`${C}.counter`, {
              count: notes.length,
              max: limits.count,
              chars: formatCount(chars),
              total: formatCount(limits.total),
            })}
          </p>
        </>
      )}
      {settings ? (
        <div className="flex flex-col divide-y border-t">
          <SwitchRow
            label={t(`${C}.use`)}
            hint={t(`${C}.useHint`)}
            checked={settings.enabled}
            disabled={!mayChange || saveSettings.isPending}
            onChange={(enabled) => {
              setSwitch({ enabled })
            }}
          />
          <SwitchRow
            label={t(`${C}.inTexts`)}
            hint={t(`${C}.inTextsHint`)}
            checked={settings.in_texts}
            disabled={!mayChange || !settings.enabled || saveSettings.isPending}
            onChange={(in_texts) => {
              setSwitch({ in_texts })
            }}
          />
        </div>
      ) : null}
      {editing !== null ? (
        <AiNoteDialog
          initial={"note" in editing ? editing.note.text : editing.text}
          editing={"note" in editing}
          max={limits.text}
          saving={busy}
          onSave={saveNote}
          onClose={() => {
            setEditing(null)
          }}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null)
          }
        }}
        title={t(`${C}.removeTitle`)}
        description={t(`${C}.removeDescription`)}
        confirmLabel={t(`${C}.remove`)}
        destructive
        onConfirm={() => {
          const gone = removing
          if (gone) {
            write.remove.mutate(gone.id, {
              onSuccess: () => toast.success(t(`${C}.removed`)),
              onError: (failure) => toast.error(errorText(t, failure)),
            })
          }
        }}
      />
    </SectionCard>
  )
}

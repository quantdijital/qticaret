import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { useRenameConversation } from "../api/queries"
import { TITLE_MAX } from "../api/types"
import type { Conversation } from "../api/types"
import { PlannedDialog } from "./planned-dialog"

interface DialogProps {
  conversation: Conversation
  onClose: () => void
}

/** A conversation's title, 1–120 characters; saved to the list and the open thread at once. */
export function RenameConversationDialog({ conversation, onClose }: DialogProps) {
  const { t } = useTranslation()
  const rename = useRenameConversation()
  const [title, setTitle] = useState(conversation.title)
  const fieldId = useId()
  const next = title.trim()
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t("ai.chat.renameTitle")}
      size="sm"
      dirty={next !== conversation.title}
      canSubmit={next !== ""}
      saving={rename.isPending}
      onSubmit={() => {
        rename.mutate(
          { id: conversation.id, title: next },
          {
            onSuccess: onClose,
            onError: () => {
              toast.error(t("ai.chat.renameError"))
            },
          }
        )
      }}
    >
      <DialogBody>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={fieldId}>{t("ai.chat.renameField")}</Label>
          <Input
            id={fieldId}
            value={title}
            maxLength={TITLE_MAX}
            placeholder={t("ai.chat.renameExample")}
            autoComplete="off"
            onChange={(event) => {
              setTitle(event.target.value)
            }}
          />
        </div>
      </DialogBody>
    </FormDialog>
  )
}

/**
 * A delete refused while a plan waits in the conversation (adr/0093 Ek
 * "Planlı eylemler"): says so, and opens "Planlananlar" to cancel it.
 */
export function ConversationHasPlansDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const [planned, setPlanned] = useState(false)
  return (
    <>
      <ConfirmDialog
        open={open}
        onOpenChange={onOpenChange}
        title={t("ai.chat.hasPlansTitle")}
        description={t("ai.chat.hasPlansText")}
        confirmLabel={t("ai.chat.hasPlansOpen")}
        onConfirm={() => {
          onOpenChange(false)
          setPlanned(true)
        }}
      />
      <PlannedDialog open={planned} onOpenChange={setPlanned} />
    </>
  )
}

/** Asks before a conversation and its messages go for good; the list itself deletes. */
export function DeleteConversationDialog({
  conversation,
  onClose,
  onConfirm,
}: DialogProps & { onConfirm: () => void }) {
  const { t } = useTranslation()
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
      title={t("ai.chat.deleteTitle")}
      description={t("ai.chat.deleteText", { title: conversation.title })}
      confirmLabel={t("ai.chat.deleteConfirm")}
      destructive
      onConfirm={onConfirm}
    />
  )
}

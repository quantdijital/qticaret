import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"

const S = "ai.assistant.setting"

export interface AssistantEnableConfirmProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/**
 * The question asked before the AI chat is turned on, wherever it is
 * turned on (Settings › Yapay zekâ, the one-step card): what it does,
 * where staff's words go (a service that may be abroad) and how long
 * they are kept (adr/0079 §8, KVKK). Nothing turns the chat on without it.
 */
export function AssistantEnableConfirm({
  open,
  onOpenChange,
  onConfirm,
}: AssistantEnableConfirmProps) {
  const { t } = useTranslation()
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(`${S}.confirmTitle`)}
      description={t(`${S}.confirmDescription`)}
      confirmLabel={t(`${S}.confirmAction`)}
      onConfirm={onConfirm}
    >
      <ul className="flex list-disc flex-col gap-2 pl-5 text-sm leading-5">
        <li>{t(`${S}.confirmWhat`)}</li>
        <li>{t(`${S}.confirmWhere`)}</li>
        <li>{t(`${S}.confirmKeep`)}</li>
      </ul>
    </ConfirmDialog>
  )
}

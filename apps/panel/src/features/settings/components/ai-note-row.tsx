import { MoreHorizontal, Pencil, Trash2 } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import { HiddenHint, InfoTip } from "@qticaret/admin-ui/patterns/info-tip"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { Switch } from "@qticaret/admin-ui/ui/switch"
import type { ShopNote } from "@/features/settings/api/ai-notes"

const C = "ai.notes"

/** A note's first words, for its ⋯ button's name. */
const shortOf = (text: string): string => {
  const chars = Array.from(text)
  return chars.length <= 40 ? text : `${chars.slice(0, 40).join("").trimEnd()}…`
}

/** A note: its text, where it came from and who last changed it; ⋯ for a writer. */
export function NoteRow({
  note,
  mayChange,
  busy,
  onEdit,
  onRemove,
}: {
  note: ShopNote
  mayChange: boolean
  busy: boolean
  onEdit: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const assistant = note.source === "assistant"
  return (
    <li className="flex items-start gap-3 px-5 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm break-words">{note.text}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            {assistant ? <AiSparkle className="size-3.5" /> : null}
            {t(assistant ? `${C}.sourceAssistant` : `${C}.sourcePerson`)}
          </span>
          {note.updated_by_name ? (
            <span>{t(`${C}.editedBy`, { name: note.updated_by_name })}</span>
          ) : null}
        </p>
      </div>
      {mayChange ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              aria-label={t(`${C}.actionsFor`, { text: shortOf(note.text) })}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil />
              {t(`${C}.edit`)}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onRemove}>
              <Trash2 />
              {t(`${C}.remove`)}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  )
}

/** One switch line under the notes, its longer words behind (i). */
export function SwitchRow({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  disabled: boolean
  onChange: (next: boolean) => void
}) {
  const hintId = useId()
  return (
    <div className="flex min-h-14 items-center gap-4 px-5 py-3">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium">
        {label}
        <InfoTip name={label} hintId={hintId} hint={hint} />
        <HiddenHint id={hintId}>{hint}</HiddenHint>
      </div>
      <Switch
        aria-label={label}
        aria-describedby={hintId}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  )
}

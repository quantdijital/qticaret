import { Copy } from "lucide-react"
import { useId, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { MAILBOX_LOCAL_PART, MAILBOX_ORDER_MAX } from "@qticaret/types/control-plane"
import { FormDialog } from "@qticaret/admin-ui/patterns/form-dialog"
import { NumberField } from "@qticaret/admin-ui/patterns/number-field"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { DialogBody } from "@qticaret/admin-ui/ui/dialog"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { formatMinorMoney } from "@/features/ai/api/credits"
import { useMailboxChange } from "@/features/mailboxes/api/mailboxes"
import { errorText } from "@/lib/errors"

const M = "mailboxes"

const closer = (onClose: () => void) => (open: boolean) => {
  if (!open) {
    onClose()
  }
}

/**
 * A dialog that carries a password closes with its change forgotten
 * (docs/27 M7 security review): the typed password (the mutation's
 * variables) and the made one (its data) are not held after it.
 */
const forgetting = (change: { reset: () => void }, onClose: () => void) =>
  closer(() => {
    change.reset()
    onClose()
  })

/** The error under a dialog's fields, read out when it comes. */
function Failure({ error }: { error: unknown }) {
  const { t } = useTranslation()
  return (
    <div aria-live="polite">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{errorText(t, error)}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  )
}

/** A password typed by the owner, or left empty for the platform to make a strong one. */
function PasswordField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t(`${M}.password`)}</Label>
      <Input
        id={id}
        type="password"
        autoComplete="new-password"
        value={value}
        // placeholder-exempt: a password field shows no example
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
      <p className="text-xs text-muted-foreground">{t(`${M}.passwordHint`)}</p>
    </div>
  )
}

/** "Posta kutusu ekle": the address's name, the person's name, a password or none. */
export function AddMailboxDialog({
  domain,
  left,
  onDone,
  onClose,
}: {
  domain: string
  left: number
  onDone: (password: string | null, address: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const change = useMailboxChange()
  const [localPart, setLocalPart] = useState("")
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  const guard = useDiscardGuard(localPart !== "" || name !== "" || password !== "")
  const local = localPart.trim().toLowerCase()
  const valid = MAILBOX_LOCAL_PART.test(local)
  const addressId = useId()
  const nameId = useId()
  return (
    <FormDialog
      open
      onOpenChange={forgetting(change, onClose)}
      title={t(`${M}.add.title`)}
      description={t(`${M}.add.description`, { left })}
      size="sm"
      dirty
      guard={guard}
      saving={change.isPending}
      canSubmit={valid}
      submitLabel={t(`${M}.add.submit`)}
      onSubmit={() => {
        change.mutate(
          { action: "create", local_part: local, name: name.trim(), password: password || null },
          {
            onSuccess: (made) => {
              onDone(made, `${local}@${domain}`)
              change.reset()
            },
          }
        )
      }}
    >
      <DialogBody>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={addressId}>{t(`${M}.add.address`)}</Label>
          <div className="flex items-center gap-2">
            <Input
              id={addressId}
              value={localPart}
              placeholder={t(`${M}.add.addressPlaceholder`)}
              autoComplete="off"
              onChange={(event) => {
                setLocalPart(event.target.value)
                change.reset()
              }}
            />
            <span className="shrink-0 text-sm text-muted-foreground">@{domain}</span>
          </div>
          {localPart !== "" && !valid ? (
            <p className="text-xs text-destructive-text">{t(`${M}.add.addressInvalid`)}</p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={nameId}>{t(`${M}.add.name`)}</Label>
          <Input
            id={nameId}
            value={name}
            maxLength={80}
            placeholder={t(`${M}.add.namePlaceholder`)}
            onChange={(event) => {
              setName(event.target.value)
            }}
          />
        </div>
        <PasswordField value={password} onChange={setPassword} />
        <Failure error={change.error} />
      </DialogBody>
    </FormDialog>
  )
}

/** "Şifre sıfırla": a new password typed, or one made by the platform. */
export function ResetPasswordDialog({
  mailbox,
  onDone,
  onClose,
}: {
  mailbox: { id: string; address: string }
  onDone: (password: string | null) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const change = useMailboxChange()
  const [password, setPassword] = useState("")
  const guard = useDiscardGuard(password !== "")
  return (
    <FormDialog
      open
      onOpenChange={forgetting(change, onClose)}
      title={t(`${M}.reset.title`)}
      description={t(`${M}.reset.description`, { address: mailbox.address })}
      size="sm"
      dirty
      guard={guard}
      saving={change.isPending}
      submitLabel={t(`${M}.reset.submit`)}
      onSubmit={() => {
        change.mutate(
          { action: "reset_password", mailbox_id: mailbox.id, password: password || null },
          {
            onSuccess: (made) => {
              onDone(made)
              change.reset()
            },
          }
        )
      }}
    >
      <DialogBody>
        <PasswordField value={password} onChange={setPassword} />
        <Failure error={change.error} />
      </DialogBody>
    </FormDialog>
  )
}

/** The password the platform made, shown this once: copied, then gone. */
export function PasswordOnceDialog({
  address,
  password,
  onClose,
}: {
  address: string
  password: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const guard = useDiscardGuard(false)
  return (
    <FormDialog
      open
      onOpenChange={closer(onClose)}
      title={t(`${M}.once.title`)}
      description={t(`${M}.once.description`, { address })}
      size="sm"
      dirty={false}
      guard={guard}
      saving={false}
      submitLabel={t(`${M}.once.done`)}
      onSubmit={onClose}
    >
      <DialogBody>
        <div className="flex items-start gap-2">
          <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 font-mono text-sm">
            {password}
          </code>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t(`${M}.once.copy`)}
            onClick={() => {
              void navigator.clipboard.writeText(password).then(() => {
                toast.success(t(`${M}.once.copied`))
              })
            }}
          >
            <Copy aria-hidden="true" />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t(`${M}.once.never`)}</p>
      </DialogBody>
    </FormDialog>
  )
}

/** "Ek posta kutusu iste": how many, at the platform's monthly price; staff approve it. */
export function OrderMailboxesDialog({ price, onClose }: { price: number; onClose: () => void }) {
  const { t } = useTranslation()
  const change = useMailboxChange()
  const [text, setText] = useState("1")
  const guard = useDiscardGuard(false)
  const count = /^\d{1,2}$/.test(text.trim()) ? Number(text.trim()) : null
  const valid = count !== null && count >= 1 && count <= MAILBOX_ORDER_MAX
  const countId = useId()
  return (
    <FormDialog
      open
      onOpenChange={closer(onClose)}
      title={t(`${M}.order.title`)}
      description={t(`${M}.order.description`, { price: formatMinorMoney(price, "TRY") })}
      size="sm"
      dirty
      guard={guard}
      saving={change.isPending}
      canSubmit={valid}
      submitLabel={t(`${M}.order.submit`)}
      onSubmit={() => {
        if (!valid) {
          return
        }
        change.mutate(
          { action: "order", count },
          {
            onSuccess: () => {
              toast.success(t(`${M}.order.sent`))
              onClose()
            },
          }
        )
      }}
    >
      <DialogBody>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={countId}>{t(`${M}.order.count`)}</Label>
          <NumberField
            plain
            id={countId}
            className="w-32"
            value={text}
            min={1}
            max={MAILBOX_ORDER_MAX}
            placeholder="1"
            onChange={(event) => {
              setText(event.target.value)
              change.reset()
            }}
          />
          {valid ? (
            <p className="text-xs text-muted-foreground tabular-nums">
              {t(`${M}.order.total`, { total: formatMinorMoney(price * count, "TRY") })}
            </p>
          ) : null}
        </div>
        <Failure error={change.error} />
      </DialogBody>
    </FormDialog>
  )
}

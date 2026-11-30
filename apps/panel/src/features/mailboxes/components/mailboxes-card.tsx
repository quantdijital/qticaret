import { useQuery } from "@tanstack/react-query"
import { ExternalLink, Hourglass } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { Alert, AlertDescription } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatMinorMoney } from "@/features/ai/api/credits"
import { useStaff } from "@/features/auth/api/staff"
import {
  mailboxesQuery,
  mayReadMailboxes,
  useMailboxChange,
} from "@/features/mailboxes/api/mailboxes"
import type { MailboxView } from "@/features/mailboxes/api/mailboxes"
import { errorText } from "@/lib/errors"
import {
  AddMailboxDialog,
  OrderMailboxesDialog,
  PasswordOnceDialog,
  ResetPasswordDialog,
} from "./mailbox-dialogs"
import { MailboxDns, MailboxRow } from "./mailbox-parts"

const M = "mailboxes"

type Open =
  | { kind: "add" }
  | { kind: "order" }
  | { kind: "reset"; mailbox: { id: string; address: string } }
  | { kind: "delete"; mailbox: { id: string; address: string } }
  | { kind: "disable" }
  | { kind: "once"; address: string; password: string }
  | null

/**
 * "Kurumsal e-posta" (docs/27 M7): real mailboxes on the shop's domain
 * (ahmet@magaza.com), read in the provider's web mail and on phones. Off,
 * it says what is missing (a verified sender, forwarding off) and the
 * owner turns it on; on, the MX state and DNS records, the mailboxes with
 * their use, the rights left, and "Ek posta kutusu iste" (staff approve).
 * Every change is the owner's and asks them to prove it again; a password
 * the platform makes shows once. Drawn only where the platform offers it.
 */
export function MailboxesCard() {
  const { t } = useTranslation()
  const role = useStaff()?.role
  const query = useQuery({ ...mailboxesQuery(), enabled: mayReadMailboxes(role) })
  const change = useMailboxChange()
  const [open, setOpen] = useState<Open>(null)
  const answer = query.data
  if (!mayReadMailboxes(role) || !answer?.available || !answer.mailboxes) {
    return null
  }
  const view = answer.mailboxes
  const owner = role === "owner"
  const close = () => {
    setOpen(null)
  }
  const showPassword = (address: string) => (password: string | null) => {
    setOpen(password ? { kind: "once", address, password } : null)
  }

  return (
    <SectionCard
      title={t(`${M}.title`)}
      description={t(`${M}.description`)}
      action={
        view.enabled && view.webmail_url ? (
          <Button asChild size="sm" variant="outline">
            <a href={view.webmail_url} target="_blank" rel="noopener noreferrer">
              {t(`${M}.webmail`)}
              <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-4 text-[13px]">
        {view.enabled ? (
          <Enabled
            view={view}
            owner={owner}
            busy={change.isPending}
            onCheck={() => {
              change.mutate({ action: "check" })
            }}
            onOpen={setOpen}
          />
        ) : (
          <Disabled
            view={view}
            owner={owner}
            busy={change.isPending}
            onEnable={() => {
              change.mutate({ action: "enable" })
            }}
          />
        )}
        <div aria-live="polite">
          {change.isError ? (
            <Alert variant="destructive">
              <AlertDescription>{errorText(t, change.error)}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      </div>
      {open?.kind === "add" && view.domain ? (
        <AddMailboxDialog
          domain={view.domain}
          left={Math.max(0, view.included + view.extra - view.used)}
          onDone={(password, address) => {
            showPassword(address)(password)
          }}
          onClose={close}
        />
      ) : null}
      {open?.kind === "reset" ? (
        <ResetPasswordDialog
          mailbox={open.mailbox}
          onDone={showPassword(open.mailbox.address)}
          onClose={close}
        />
      ) : null}
      {open?.kind === "once" ? (
        <PasswordOnceDialog address={open.address} password={open.password} onClose={close} />
      ) : null}
      {open?.kind === "order" ? (
        <OrderMailboxesDialog price={view.extra_price} onClose={close} />
      ) : null}
      <ConfirmDialog
        open={open?.kind === "delete"}
        onOpenChange={(next) => {
          if (!next) {
            close()
          }
        }}
        title={t(`${M}.delete.title`)}
        description={t(`${M}.delete.description`, {
          address: open?.kind === "delete" ? open.mailbox.address : "",
        })}
        confirmLabel={t(`${M}.delete.confirm`)}
        destructive
        onConfirm={() => {
          if (open?.kind === "delete") {
            change.mutate({ action: "delete", mailbox_id: open.mailbox.id })
          }
          close()
        }}
      />
      <ConfirmDialog
        open={open?.kind === "disable"}
        onOpenChange={(next) => {
          if (!next) {
            close()
          }
        }}
        title={t(`${M}.disable.title`)}
        description={t(`${M}.disable.description`)}
        confirmLabel={t(`${M}.disable.confirm`)}
        destructive
        onConfirm={() => {
          change.mutate({ action: "disable" })
          close()
        }}
      />
    </SectionCard>
  )
}

/** Off: what stands in the way, or the owner's "Aç". */
function Disabled({
  view,
  owner,
  busy,
  onEnable,
}: {
  view: MailboxView
  owner: boolean
  busy: boolean
  onEnable: () => void
}) {
  const { t } = useTranslation()
  const blocker = !view.sender_ready
    ? t(`${M}.needsSender`)
    : view.forwarding_on
      ? t(`${M}.forwardingOn`)
      : null
  return (
    <>
      <p className="text-muted-foreground">
        {t(`${M}.offer`, { included: view.included, quota: Math.round(view.quota_mb / 1024) })}
      </p>
      {blocker ? (
        <Alert role="status">
          <AlertDescription className="text-foreground">{blocker}</AlertDescription>
        </Alert>
      ) : owner ? (
        <div className="flex justify-end">
          <Button disabled={busy} onClick={onEnable}>
            {t(`${M}.enable`)}
          </Button>
        </div>
      ) : null}
    </>
  )
}

/** On: the MX and its records, the mailboxes, the rights and the requests. */
function Enabled({
  view,
  owner,
  busy,
  onCheck,
  onOpen,
}: {
  view: MailboxView
  owner: boolean
  busy: boolean
  onCheck: () => void
  onOpen: (open: Open) => void
}) {
  const { t } = useTranslation()
  const rights = view.included + view.extra
  const left = Math.max(0, rights - view.used)
  return (
    <>
      <MailboxDns view={view} busy={busy} onCheck={onCheck} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium tabular-nums">
          {t(`${M}.used`, { used: view.used, rights, left })}
        </p>
        {owner ? (
          <div className="flex flex-wrap gap-2">
            {view.pending_order === null ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  onOpen({ kind: "order" })
                }}
              >
                {t(`${M}.orderMore`)}
              </Button>
            ) : null}
            <Button
              size="sm"
              disabled={busy || left === 0}
              onClick={() => {
                onOpen({ kind: "add" })
              }}
            >
              {t(`${M}.add.open`)}
            </Button>
          </div>
        ) : null}
      </div>
      {view.pending_order ? (
        <Alert role="status">
          <Hourglass aria-hidden="true" />
          <AlertDescription className="text-foreground">
            {t(`${M}.pending`, {
              n: view.pending_order.count,
              price: formatMinorMoney(view.extra_price, "TRY"),
            })}
          </AlertDescription>
        </Alert>
      ) : null}
      {view.mailboxes.length === 0 ? (
        <p className="text-muted-foreground">{t(`${M}.none`)}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-md border">
          {view.mailboxes.map((mailbox) => (
            <MailboxRow
              key={mailbox.id}
              mailbox={mailbox}
              owner={owner}
              busy={busy}
              onReset={() => {
                onOpen({ kind: "reset", mailbox })
              }}
              onDelete={() => {
                onOpen({ kind: "delete", mailbox })
              }}
            />
          ))}
        </ul>
      )}
      {owner && view.mailboxes.length === 0 ? (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              onOpen({ kind: "disable" })
            }}
          >
            {t(`${M}.disable.open`)}
          </Button>
        </div>
      ) : null}
    </>
  )
}

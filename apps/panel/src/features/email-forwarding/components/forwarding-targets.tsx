import { useState } from "react"
import { useTranslation } from "react-i18next"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import { useForwardingChange } from "@/features/email-forwarding/api/email-forwarding"
import type {
  EmailForwarding,
  ForwardTarget,
} from "@/features/email-forwarding/api/email-forwarding"

const F = "emailForwarding.targets"

/** A pending target: the six-digit code typed, or sent again. */
function CodeEntry({ target }: { target: ForwardTarget }) {
  const { t } = useTranslation()
  const [code, setCode] = useState("")
  const change = useForwardingChange(() => {
    setCode("")
  })
  const id = `forward-code-${target.id}`
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        change.mutate({ action: "verify_target", target_id: target.id, code })
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={id} className="text-xs">
          {t(`${F}.code`)}
        </Label>
        <Input
          id={id}
          className="w-32"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder={t(`${F}.codePlaceholder`)}
          value={code}
          onChange={(event) => {
            setCode(event.target.value.replace(/\D/g, ""))
          }}
        />
      </div>
      <Button type="submit" size="sm" disabled={code.length !== 6 || change.isPending}>
        {t(`${F}.confirm`)}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={change.isPending}
        onClick={() => {
          change.mutate({ action: "resend_code", target_id: target.id })
        }}
      >
        {t(`${F}.resend`)}
      </Button>
    </form>
  )
}

/**
 * The addresses mail is forwarded to (at most five), each shown masked
 * with its state; a new one gets a code by e-mail and works once the code
 * is typed here. Removing one removes its forwards.
 */
export function ForwardingTargets({
  forwarding,
  owner,
}: {
  forwarding: EmailForwarding
  owner: boolean
}) {
  const { t } = useTranslation()
  const [address, setAddress] = useState("")
  const change = useForwardingChange((done) => {
    if (done.action === "add_target") {
      setAddress("")
    }
  })
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-medium">{t(`${F}.title`)}</h3>
        <p className="text-xs text-muted-foreground">{t(`${F}.hint`)}</p>
      </div>
      {forwarding.targets.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t(`${F}.empty`)}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {forwarding.targets.map((target) => (
            <li key={target.id} className="flex flex-col gap-2 px-3 py-2.5">
              <span className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono">{target.address_masked}</span>
                {target.stopped ? (
                  <StatusBadge tone="danger">{t(`${F}.status.stopped`)}</StatusBadge>
                ) : (
                  <StatusBadge tone={target.status === "verified" ? "success" : "warning"}>
                    {t(`${F}.status.${target.status}`)}
                  </StatusBadge>
                )}
                {owner ? (
                  <Button
                    className="ml-auto"
                    size="sm"
                    variant="ghost"
                    disabled={change.isPending}
                    onClick={() => {
                      change.mutate({ action: "remove_target", target_id: target.id })
                    }}
                  >
                    {t(`${F}.remove`)}
                  </Button>
                ) : null}
              </span>
              {target.stopped ? (
                <p className="text-xs text-muted-foreground">
                  {t(`${F}.stopped.${target.stopped}`)}
                </p>
              ) : null}
              {owner && target.status === "pending" ? <CodeEntry target={target} /> : null}
            </li>
          ))}
        </ul>
      )}
      {owner && forwarding.targets.length < 5 ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            change.mutate({ action: "add_target", address: address.trim() })
          }}
        >
          <div className="flex min-w-64 flex-1 flex-col gap-1">
            <Label htmlFor="forward-target-address">{t(`${F}.address`)}</Label>
            <Input
              id="forward-target-address"
              type="email"
              autoComplete="email"
              placeholder={t(`${F}.addressPlaceholder`)}
              value={address}
              onChange={(event) => {
                setAddress(event.target.value)
              }}
            />
          </div>
          <Button type="submit" disabled={address.trim() === "" || change.isPending}>
            {t(`${F}.add`)}
          </Button>
        </form>
      ) : null}
    </div>
  )
}

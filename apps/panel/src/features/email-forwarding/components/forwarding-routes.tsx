import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { useForwardingChange } from "@/features/email-forwarding/api/email-forwarding"
import type { EmailForwarding } from "@/features/email-forwarding/api/email-forwarding"

const F = "emailForwarding.routes"
const OFF = "off"
// The control plane's rule (`EMAIL_FORWARD_LOCAL_PART`): checked there again
const LOCAL_PART = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/

/**
 * Which address goes where: `info@<domain>` → a target (a pending one
 * forwards once confirmed), at most twenty; and the catch-all for every
 * other address, off by default and only to a confirmed target.
 */
export function ForwardingRoutes({
  forwarding,
  owner,
}: {
  forwarding: EmailForwarding
  owner: boolean
}) {
  const { t } = useTranslation()
  const [localPart, setLocalPart] = useState("")
  const [targetId, setTargetId] = useState("")
  const change = useForwardingChange((done) => {
    if (done.action === "add_route") {
      setLocalPart("")
    }
  })
  const masked = new Map(forwarding.targets.map((target) => [target.id, target.address_masked]))
  const verified = forwarding.targets.filter((target) => target.status === "verified")
  const part = localPart.trim().toLowerCase()
  const chosen = targetId === "" ? (forwarding.targets[0]?.id ?? "") : targetId
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-medium">{t(`${F}.title`)}</h3>
        <p className="text-xs text-muted-foreground">{t(`${F}.hint`)}</p>
      </div>
      {forwarding.routes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t(`${F}.empty`)}</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {forwarding.routes.map((route) => (
            <li key={route.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="font-mono">{`${route.local_part}@${forwarding.domain}`}</span>
              <span aria-hidden="true">→</span>
              <span className="font-mono text-muted-foreground">
                {masked.get(route.target_id) ?? ""}
              </span>
              {owner ? (
                <Button
                  className="ml-auto"
                  size="sm"
                  variant="ghost"
                  disabled={change.isPending}
                  onClick={() => {
                    change.mutate({ action: "remove_route", route_id: route.id })
                  }}
                >
                  {t(`${F}.remove`)}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {owner && forwarding.targets.length > 0 ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            change.mutate({ action: "add_route", local_part: part, target_id: chosen })
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="forward-route-local">{t(`${F}.localPart`)}</Label>
            <span className="flex items-center gap-1">
              <Input
                id="forward-route-local"
                className="w-40"
                placeholder={t(`${F}.localPartPlaceholder`)}
                value={localPart}
                onChange={(event) => {
                  setLocalPart(event.target.value)
                }}
              />
              <span className="text-sm text-muted-foreground">@{forwarding.domain}</span>
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span id="forward-route-target" className="text-sm font-medium">
              {t(`${F}.target`)}
            </span>
            <Select value={chosen} onValueChange={setTargetId}>
              <SelectTrigger className="w-56" aria-labelledby="forward-route-target">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {forwarding.targets.map((target) => (
                  <SelectItem key={target.id} value={target.id}>
                    {target.address_masked}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={!LOCAL_PART.test(part) || change.isPending}>
            {t(`${F}.add`)}
          </Button>
        </form>
      ) : null}
      <div className="flex flex-col gap-1">
        <span id="forward-catch-all" className="text-sm font-medium">
          {t(`${F}.catchAll`)}
        </span>
        <Select
          value={forwarding.catch_all_target_id ?? OFF}
          disabled={!owner || change.isPending}
          onValueChange={(next) => {
            change.mutate({
              action: "set",
              enabled: forwarding.enabled,
              catch_all_target_id: next === OFF ? null : next,
            })
          }}
        >
          <SelectTrigger className="w-64" aria-labelledby="forward-catch-all">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={OFF}>{t(`${F}.catchAllOff`)}</SelectItem>
            {verified.map((target) => (
              <SelectItem key={target.id} value={target.id}>
                {target.address_masked}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">{t(`${F}.catchAllHint`)}</span>
      </div>
    </div>
  )
}

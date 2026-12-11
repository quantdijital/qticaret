import { useTranslation } from "react-i18next"
import { Input } from "@qticaret/admin-ui/ui/input"
import { Label } from "@qticaret/admin-ui/ui/label"
import type { TrackingFields } from "./tracking"

// A finger's room on a phone (docs/18 §9: 44 px); the desktop keeps its 36 px
const FIELD = "max-md:h-11"

/**
 * The tracking typed by hand, folded unless BirFatura makes the labels:
 * each field with its name over it, an example inside, and the phone's
 * keyboard fit for it (letters as capitals and no autocorrect for the
 * number, a web address keyboard for the link).
 */
export function ShipTrackingFields({
  value,
  problem,
  open,
  onChange,
}: {
  value: TrackingFields
  problem: string | null
  open: boolean
  onChange: (next: TrackingFields) => void
}) {
  const { t } = useTranslation()
  const set = (key: keyof TrackingFields) => (event: { target: { value: string } }) => {
    onChange({ ...value, [key]: event.target.value })
  }
  return (
    <details className="rounded-md border px-3 py-2 text-sm" open={open || undefined}>
      <summary className="flex min-h-9 cursor-pointer items-center font-medium max-md:min-h-11">
        {t("orders.ship.trackingTitle")}
      </summary>
      <p className="mt-2 text-xs text-muted-foreground">{t("orders.ship.trackingHint")}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="ship-carrier">{t("orders.ship.carrier")}</Label>
          <Input
            id="ship-carrier"
            placeholder={t("orders.ship.carrierExample")}
            maxLength={60}
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="next"
            className={FIELD}
            value={value.carrier}
            onChange={set("carrier")}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor="ship-tracking-number">{t("orders.ship.trackingNumber")}</Label>
          <Input
            id="ship-tracking-number"
            placeholder={t("orders.ship.trackingNumberExample")}
            maxLength={60}
            // Letters and digits (TR carriers mix them): the text keyboard, no autocorrect
            inputMode="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            className={FIELD}
            value={value.number}
            onChange={set("number")}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="ship-tracking-url">{t("orders.ship.trackingUrl")}</Label>
          <Input
            id="ship-tracking-url"
            type="url"
            inputMode="url"
            placeholder={t("orders.ship.trackingUrlExample")}
            maxLength={500}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            className={FIELD}
            value={value.url}
            onChange={set("url")}
          />
        </div>
      </div>
      {problem ? <p className="mt-2 text-xs text-destructive">{t(problem)}</p> : null}
    </details>
  )
}

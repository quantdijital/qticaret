import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Checkbox } from "@qticaret/admin-ui/ui/checkbox"
import type { AlertGroup } from "@/features/notifications/api"
import { errorText } from "@/lib/errors"
import { useSetPushGroups, useTestPush } from "./api"
import type { PushDevice } from "./api"

const P = "settings.notifications.push"

interface PushDeviceOptionsProps {
  device: PushDevice
  /** The groups the member's role sees, in the server's order. */
  groups: AlertGroup[]
}

/**
 * This device's own choices: which alert groups buzz it (only those the
 * role sees) and a test push to see it works.
 */
export function PushDeviceOptions({ device, groups }: PushDeviceOptionsProps) {
  const { t } = useTranslation()
  const save = useSetPushGroups()
  const test = useTestPush()

  const toggle = (group: AlertGroup, on: boolean) => {
    const next = groups.filter((name) => (name === group ? on : device.groups.includes(name)))
    save.mutate(
      { id: device.id, groups: next },
      {
        onSuccess: () => toast.success(t(`${P}.groupsSaved`)),
        onError: (failure) => toast.error(errorText(t, failure)),
      }
    )
  }

  const sendTest = () => {
    test.mutate(device.id, {
      onSuccess: (answer) => {
        if (answer.outcome === "sent") {
          toast.success(t(`${P}.testSent`))
        } else {
          toast.error(t(answer.outcome === "gone" ? `${P}.testGone` : `${P}.testFailed`))
        }
      },
      onError: (failure) => toast.error(errorText(t, failure)),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t(`${P}.groups`)}</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {groups.map((group) => {
            const id = `push-group-${group}`
            return (
              <div key={group} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={device.groups.includes(group)}
                  disabled={save.isPending}
                  onCheckedChange={(checked) => {
                    toggle(group, checked === true)
                  }}
                />
                <label htmlFor={id} className="text-sm">
                  {t(`notifications.page.groups.${group}`)}
                </label>
              </div>
            )
          })}
        </div>
      </fieldset>
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={test.isPending}
          onClick={sendTest}
        >
          {t(`${P}.test`)}
        </Button>
      </div>
    </div>
  )
}

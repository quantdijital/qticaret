import { useQuery } from "@tanstack/react-query"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@qticaret/admin-ui/ui/select"
import { supportAssigneesQuery, useAssign } from "@/features/support/api"
import type { SupportRow } from "@/features/support/api"
import { errorText } from "@/lib/errors"

// Radix's Select takes no empty value: "nobody" is this
const NOBODY = "none"

/** Who the request is with: a choice for those who answer, its name for the others. */
export function AssigneeSelect({ request, editable }: { request: SupportRow; editable: boolean }) {
  const { t } = useTranslation()
  const people = useQuery({ ...supportAssigneesQuery(), enabled: editable })
  const assign = useAssign(request.id)
  if (!editable) {
    return <span className="text-sm">{request.assignee?.name ?? t("support.thread.nobody")}</span>
  }
  // The one assigned stays offered even when no longer on the list
  const options = [...(people.data?.assignees ?? [])]
  if (request.assignee && !options.some((each) => each.id === request.assignee?.id)) {
    options.push(request.assignee)
  }
  return (
    <Select
      value={request.assignee?.id ?? NOBODY}
      disabled={assign.isPending}
      onValueChange={(next) => {
        assign.mutate(next === NOBODY ? null : next, {
          onSuccess: () => {
            toast.success(t("support.thread.assigned"))
          },
          onError: (error) => {
            toast.error(errorText(t, error))
          },
        })
      }}
    >
      <SelectTrigger aria-label={t("support.thread.assignee")} className="w-full sm:w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NOBODY}>{t("support.thread.nobody")}</SelectItem>
        {options.map((person) => (
          <SelectItem key={person.id} value={person.id}>
            {person.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

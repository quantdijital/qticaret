import { useQuery } from "@tanstack/react-query"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import type { StatusTone } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { mappingsQuery, useRemoveMapping } from "@/features/marketplaces/api"
import type {
  MappingState,
  MarketplaceChannel,
  MarketplaceMapping,
} from "@/features/marketplaces/api"
import { MappingDialog } from "@/features/marketplaces/components/mapping-dialog"
import { errorText } from "@/lib/errors"

const TONES: Record<MappingState, StatusTone> = {
  complete: "success",
  incomplete: "danger",
  attributes_unknown: "warning",
  category_gone: "danger",
}

/**
 * Our categories mapped to Trendyol's, each with whether its required
 * attributes are all bound; editing opens the mapping dialog. Products
 * of a category without a mapping are not sent to Trendyol (P3).
 */
export function MappingsCard({ channel, ready }: { channel: MarketplaceChannel; ready: boolean }) {
  const L = `marketplaces.${channel}.mappings`
  const { t } = useTranslation()
  const query = useQuery(mappingsQuery(channel))
  const remove = useRemoveMapping(channel)
  const [editing, setEditing] = useState<MarketplaceMapping | "new" | null>(null)
  const [removing, setRemoving] = useState<MarketplaceMapping | null>(null)
  const mappings = query.data ?? []
  const taken = new Set(mappings.map((mapping) => mapping.category_id))
  const nameOf = (mapping: MarketplaceMapping) => mapping.category_name ?? mapping.category_id

  return (
    <SectionCard
      title={t(`${L}.title`)}
      description={t(`${L}.description`)}
      action={
        <Button
          type="button"
          size="sm"
          disabled={!ready}
          onClick={() => {
            setEditing("new")
          }}
        >
          <Plus />
          {t(`${L}.add`)}
        </Button>
      }
    >
      {query.isError ? (
        <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
      ) : !query.data ? (
        <LoadingRows rows={3} />
      ) : mappings.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {ready ? t(`${L}.empty`) : t(`${L}.refreshFirst`)}
        </p>
      ) : (
        <ul className="divide-y">
          {mappings.map((mapping) => (
            <li
              key={mapping.category_id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">{nameOf(mapping)}</span>
                <span className="truncate text-[13px] text-muted-foreground">
                  {mapping.remote_category?.path ?? t(`${L}.gone`)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge tone={TONES[mapping.state]}>
                  {mapping.state === "incomplete"
                    ? t(`${L}.states.incomplete`, { count: mapping.missing.length })
                    : t(`${L}.states.${mapping.state}`)}
                </StatusBadge>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t(`${L}.edit`, { name: nameOf(mapping) })}
                  onClick={() => {
                    setEditing(mapping)
                  }}
                >
                  <Pencil />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t(`${L}.remove`, { name: nameOf(mapping) })}
                  onClick={() => {
                    setRemoving(mapping)
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <MappingDialog
          channel={channel}
          mapping={editing === "new" ? null : editing}
          taken={taken}
          onClose={() => {
            setEditing(null)
          }}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null)
          }
        }}
        title={t(`${L}.removeTitle`, { name: removing ? nameOf(removing) : "" })}
        description={t(`${L}.removeDescription`)}
        confirmLabel={t(`${L}.removeConfirm`)}
        destructive
        onConfirm={() => {
          if (!removing) {
            return
          }
          remove.mutate(removing.category_id, {
            onSuccess: () => toast.success(t(`${L}.removed`)),
            onError: (error) => toast.error(errorText(t, error)),
          })
          setRemoving(null)
        }}
      />
    </SectionCard>
  )
}

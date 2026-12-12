import type { UseQueryResult } from "@tanstack/react-query"
import { Save } from "lucide-react"
import { useTranslation } from "react-i18next"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { CollapsibleSection } from "@qticaret/admin-ui/patterns/collapsible-section"
import { EmptyState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import type { DesignCard as Design, DesignGallery } from "./api"
import { DesignCard, DesignRow } from "./design-card"
import { GallerySection } from "./gallery-section"

const G = "storefront.gallery.saved"

interface SavedLooksProps {
  designs: UseQueryResult<DesignGallery>
  savedCount: number
  limits: DesignGallery["limits"]
  savedFull: boolean
  busy: boolean
  onSave: () => void
  onApply: (design: Design, name: string) => void
}

/**
 * "Kaydettiklerim" (adr/0064): the named looks as one quiet list, keeping
 * the current look by name its own action at the top; then the automatic
 * saves folded into one list, closed until opened (the person's choice
 * remembered): they are the safety net, not the choice.
 */
export function SavedLooks({
  designs,
  savedCount,
  limits,
  savedFull,
  busy,
  onSave,
  onApply,
}: SavedLooksProps) {
  const { t } = useTranslation()
  const gallery = designs.data
  // The count once it is known: not "0/10" while loading or when it could not be read
  const title = gallery
    ? t(`${G}.title`, { count: savedCount, max: limits.saved })
    : t(`${G}.heading`)
  const named = gallery?.designs.filter((each) => each.kind === "saved") ?? []
  const auto = gallery?.designs.filter((each) => each.kind === "auto") ?? []
  // The newest, whatever order the list comes in (ISO dates compare as text)
  const latest = auto.reduce<Design | undefined>(
    (newest, each) => (!newest || each.created_at > newest.created_at ? each : newest),
    undefined
  )
  const empty = gallery?.designs.length === 0
  return (
    <GallerySection
      title={title}
      hint={t(`${G}.about`, { max: limits.auto })}
      action={
        gallery && !empty ? (
          <Button
            variant="outline"
            size="sm"
            disabled={savedFull}
            aria-label={t("storefront.gallery.current.save")}
            title={savedFull ? t("storefront.gallery.current.full") : undefined}
            onClick={onSave}
          >
            <Save />
            {t("storefront.gallery.current.saveShort")}
          </Button>
        ) : null
      }
    >
      {savedFull ? (
        <p className="text-[13px] text-muted-foreground">{t("storefront.gallery.current.full")}</p>
      ) : null}
      {designs.isError ? (
        // Said once, in the bar above
        <p className="text-sm text-muted-foreground">{t(`${G}.unavailable`)}</p>
      ) : !gallery ? (
        <div aria-busy="true" className="flex flex-col divide-y rounded-xl border bg-card">
          <span className="sr-only">{t("common.loading")}</span>
          {[0, 1].map((index) => (
            <div key={index} className="flex items-center gap-4 p-3">
              <Skeleton className="aspect-[16/10] w-28 rounded-md" />
              <Skeleton className="h-5 w-40" />
            </div>
          ))}
        </div>
      ) : empty ? (
        <EmptyState
          text={t(`${G}.empty`)}
          action={
            <Button variant="outline" size="sm" disabled={savedFull} onClick={onSave}>
              <Save />
              {t(`${G}.emptyAction`)}
            </Button>
          }
        />
      ) : (
        <>
          {named.length > 0 ? (
            <div className="flex flex-col divide-y rounded-xl border bg-card shadow-card">
              {named.map((design) => (
                <DesignCard
                  key={design.id}
                  design={design}
                  savedFull={savedFull}
                  busy={busy}
                  onApply={onApply}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t(`${G}.namedEmpty`)}</p>
          )}
          {latest ? (
            <CollapsibleSection
              id="looks-auto"
              name="storefront.looks.auto"
              title={t(`${G}.autoTitle`, { count: auto.length })}
              summary={t(`${G}.autoLatest`, { date: formatDateTime(latest.created_at) })}
              description={t(`${G}.autoNote`, { max: limits.auto })}
            >
              <ul className="-my-1 flex flex-col divide-y">
                {auto.map((design) => (
                  <DesignRow
                    key={design.id}
                    design={design}
                    savedFull={savedFull}
                    busy={busy}
                    onApply={onApply}
                  />
                ))}
              </ul>
            </CollapsibleSection>
          ) : null}
        </>
      )}
    </GallerySection>
  )
}

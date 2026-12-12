import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Eye, Paintbrush } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"
import { TitleTip } from "@qticaret/admin-ui/patterns/info-tip"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { layoutQuery } from "@/features/storefront/api/layout"
import type { DesignGallery, PresetCard } from "./api"
import { lookName } from "./design-name"
import { DesignThumb } from "./design-thumb"
import { draftSketch } from "./draft-summary"
import { hasNewVersion, isLook } from "./families"
import { PresetPicture } from "./preset-card"
import { useDraftPreview } from "./use-draft-preview"

const G = "storefront.gallery.current"

interface CurrentLookCardProps {
  gallery: DesignGallery
  presets: readonly PresetCard[]
}

/** Where the design stands, said once: live and the same, waiting to be published, or never live. */
function Standing({ gallery, liveName }: { gallery: DesignGallery; liveName: string }) {
  const { t } = useTranslation()
  const { draft, live } = gallery.current
  if (!(live.revision > 0 && live.published_at)) {
    return (
      <>
        <StatusBadge tone="neutral">{t(`${G}.notLive`)}</StatusBadge>
        <span>{t(`${G}.defaultShown`)}</span>
      </>
    )
  }
  const date = formatDateTime(live.published_at)
  return draft.has_changes ? (
    <>
      <StatusBadge tone="warning">{t(`${G}.draftChanged`)}</StatusBadge>
      <span>{t(`${G}.liveIs`, { name: liveName, date })}</span>
    </>
  ) : (
    <>
      <StatusBadge tone="success">{t("storefront.gallery.badge.live")}</StatusBadge>
      <span>{t(`${G}.since`, { date })}</span>
    </>
  )
}

/**
 * "Şu anki görünüm" as one row: the draft's picture (the ready-made look's
 * own when the draft came from one, else drawn from the draft), its name
 * and where it stands; preview it as the storefront draws it, or edit it.
 * Keeping it by name is the saved looks' own action, below.
 */
export function CurrentLookCard({ gallery, presets }: CurrentLookCardProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const layout = useQuery(layoutQuery())
  const preview = useDraftPreview()
  const { draft, live } = gallery.current
  const draftName = lookName(t, draft, presets, gallery.designs)
  const liveName = lookName(t, live, presets, gallery.designs)
  const source = draft.design_id ? undefined : presets.find((each) => isLook(each, draft.preset))
  const newer = source !== undefined && hasNewVersion(source)
  const sketch = layout.data ? draftSketch(layout.data.draft) : null
  const title = t(`${G}.title`)
  return (
    <section
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-3 text-card-foreground shadow-card sm:flex-row sm:items-center sm:pr-5"
    >
      <div className="w-full shrink-0 overflow-hidden rounded-lg sm:w-40">
        {source?.preview_url ? (
          <PresetPicture preset={source} className="rounded-none border-0" />
        ) : sketch ? (
          <DesignThumb summary={sketch} className="rounded-none border-0" />
        ) : (
          <Skeleton className="aspect-[16/10] w-full rounded-none" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 px-1 sm:px-0">
        <div className="flex items-center gap-1.5">
          <h2 id={titleId} className="text-xs font-medium text-muted-foreground">
            {title}
          </h2>
          <TitleTip title={title} hint={t(`${G}.about`)} className="h-4" />
        </div>
        <p className="text-base leading-6 font-semibold break-words">
          {draft.edited ? t(`${G}.draftEdited`, { name: draftName }) : draftName}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
          <Standing gallery={gallery} liveName={liveName} />
        </p>
        {newer ? <p className="text-[13px] text-muted-foreground">{t(`${G}.newVersion`)}</p> : null}
      </div>
      <div className="flex shrink-0 gap-2 px-1 sm:px-0">
        <Button
          type="button"
          variant="ghost"
          disabled={preview.opening}
          aria-label={t(`${G}.previewDraft`)}
          onClick={() => void preview.open()}
          className="max-sm:flex-1"
        >
          <Eye />
          {t("storefront.gallery.presets.preview")}
        </Button>
        <Button asChild className="max-sm:flex-1">
          <Link to="/storefront/editor">
            <Paintbrush />
            {t(`${G}.edit`)}
          </Link>
        </Button>
      </div>
    </section>
  )
}

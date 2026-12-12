import { useId } from "react"
import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"
import type { PresetCard as Preset } from "./api"
import { DesignThumb } from "./design-thumb"
import { familyLook, familyState, hasNewVersion } from "./families"
import type { PresetFamily } from "./families"
import { LookState } from "./look-state"

const G = "storefront.gallery"

/** A look's one state (live, else in the draft) and a newer version; its tone shows in its picture. */
export function PresetBadges({ preset }: { preset: Preset }) {
  return (
    <LookState
      live={preset.live !== null}
      inDraft={preset.in_draft !== null}
      newer={hasNewVersion(preset)}
    />
  )
}

/** The look's picture where it has one, else its sketch. */
export function PresetPicture({
  preset,
  className,
}: {
  preset: Preset
  className?: string | undefined
}) {
  const { t } = useTranslation()
  return preset.preview_url ? (
    <img
      src={preset.preview_url}
      alt={t(`${G}.thumbAlt`, { name: preset.name })}
      loading="lazy"
      className={cn("aspect-[16/10] w-full rounded-md border object-cover object-top", className)}
    />
  ) : (
    <DesignThumb summary={preset.summary} className={className} />
  )
}

interface PresetCardProps {
  family: PresetFamily
  /** The look up close, with "Uygula" there: the card's one action. */
  onPreview: (preset: Preset) => void
}

/**
 * A ready-made look (adr/0063 §7) as a large picture with its name and one
 * line under it; the whole picture opens it up close, where it is applied.
 * A family is one card, its own look (owner, 2026-12-12): its colour sets
 * differ in colours alone, which the theme settings choose.
 */
export function PresetCard({ family, onPreview }: PresetCardProps) {
  const { t } = useTranslation()
  const titleId = useId()
  const look = familyLook(family)
  if (!look) {
    return null
  }
  const state = familyState(family)
  return (
    <article aria-labelledby={titleId} className="group flex min-w-0 flex-col gap-3">
      <button
        type="button"
        aria-label={t(`${G}.presets.previewOf`, { name: family.name })}
        onClick={() => {
          onPreview(look)
        }}
        className="relative block w-full overflow-hidden rounded-xl ring-1 ring-border transition-[box-shadow] hover:ring-foreground/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <PresetPicture preset={look} className="rounded-none border-0" />
        <span
          aria-hidden
          className="pointer-events-none absolute right-3 bottom-3 rounded-md bg-background px-2.5 py-1 text-[13px] font-medium text-foreground opacity-0 shadow-sm transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
        >
          {t(`${G}.presets.preview`)}
        </span>
      </button>
      <div className="flex min-w-0 flex-col gap-0.5 px-0.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h3 id={titleId} className="truncate text-[15px] leading-6 font-semibold">
            {family.name}
          </h3>
          <LookState live={state.live} inDraft={state.inDraft} newer={state.newer} />
        </div>
        <p
          className="line-clamp-1 text-[13px] leading-5 text-muted-foreground"
          title={look.description}
        >
          {look.description}
        </p>
      </div>
    </article>
  )
}

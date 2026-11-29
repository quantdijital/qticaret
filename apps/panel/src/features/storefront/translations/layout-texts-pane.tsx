import { useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Badge } from "@qticaret/admin-ui/ui/badge"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"
import type { LayoutDocument } from "@/features/storefront/api/layout"
import {
  SETTINGS_PART,
  layoutTextsQuery,
  useSaveLayoutTexts,
} from "@/features/storefront/api/layout-texts"
import type { LayoutTextMap, LayoutTextPart } from "@/features/storefront/api/layout-texts"
import type { EditorPage } from "@/features/storefront/editor/editor-page"
import { sectionLabel } from "@/features/storefront/editor/section-meta"
import { findSection } from "@/features/storefront/layout/sections"
import { errorText } from "@/lib/errors"
import { SlotField } from "./slot-field"
import { missingIn, partsOfPage, withText } from "./text-slots"

const T = "storefront.translations"

function MissingBadge({ count }: { count: number }) {
  const { t } = useTranslation()
  return count > 0 ? (
    <Badge variant="outline" className="shrink-0">
      {t(`${T}.missing`, { count })}
    </Badge>
  ) : (
    <Badge variant="secondary" className="shrink-0">
      {t(`${T}.complete`)}
    </Badge>
  )
}

/**
 * The theme editor's side panel in another storefront language (adr/0089
 * Ek C5): the page's sections with their texts, the Turkish beside each
 * field, how many required texts each still misses (a section without
 * them is not drawn in the language). The design's structure is edited
 * in Turkish only; here only words. Saved whole with "Kaydet"; nothing
 * reaches shoppers until the design is published.
 */
export function LayoutTextsPane({
  locale,
  doc,
  page,
  contentPage,
  focus,
  onSaved,
}: {
  locale: string
  doc: LayoutDocument
  page: EditorPage
  contentPage: string | null
  /**
   * The section picked in the preview: its texts scrolled into view. Each
   * pick a fresh object, so the same section picked again is shown again.
   */
  focus?: { id: string } | null | undefined
  /** After a save: the editor's preview redraws with the words saved. */
  onSaved?: (() => void) | undefined
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (!focus) return
    const item = [...(list.current?.children ?? [])].find(
      (each) => (each as HTMLElement).dataset["part"] === focus.id
    )
    item?.scrollIntoView({ block: "start", behavior: "smooth" })
  }, [focus])
  const query = useQuery(layoutTextsQuery(locale))
  const save = useSaveLayoutTexts(locale)
  const saved = query.data?.draft
  const [texts, setTexts] = useState<LayoutTextMap>({})
  // The texts as last read: a newer read (the first, the server's answer) replaces the form
  // (adjusted while drawing, as React has a prop change followed)
  const [base, setBase] = useState<LayoutTextMap | undefined>(undefined)
  if (saved && saved !== base) {
    setBase(saved)
    setTexts(saved)
  }
  const parts = useMemo(
    () => partsOfPage(query.data?.parts ?? [], page, contentPage),
    [query.data?.parts, page, contentPage]
  )
  const changed = saved !== undefined && JSON.stringify(texts) !== JSON.stringify(saved)
  const missing = parts.reduce((sum, part) => sum + missingIn(part, texts), 0)
  const language = t(`${T}.name.${locale}`)

  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  if (query.isPending) {
    return <Skeleton className="m-4 h-64 rounded-lg" />
  }
  const labelOf = (part: LayoutTextPart) => {
    if (part.key === SETTINGS_PART) return t(`${T}.settingsPart`)
    const found = findSection(doc, part.key)
    return found ? sectionLabel(t, found.section, found.group === "footer").name : part.key
  }
  return (
    <section className="flex min-h-full flex-col" aria-labelledby="layout-texts-title">
      <div className="flex flex-col gap-2 border-b p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="layout-texts-title" className="text-sm font-semibold">
            {t(`${T}.paneTitle`, { language })}
          </h2>
          <MissingBadge count={missing} />
        </div>
        <p className="text-[13px] text-muted-foreground">{t(`${T}.paneHint`, { language })}</p>
      </div>
      {parts.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">{t(`${T}.noTexts`)}</p>
      ) : (
        <ol ref={list} className="flex flex-col">
          {parts.map((part) => (
            <li
              key={part.key}
              data-part={part.key}
              className="flex scroll-mt-2 flex-col gap-4 border-b p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="min-w-0 truncate text-[13px] font-medium">{labelOf(part)}</h3>
                <MissingBadge count={missingIn(part, texts)} />
              </div>
              {part.slots.map((slot) => (
                <SlotField
                  key={slot.key}
                  id={`text-${part.key}-${slot.key}`}
                  slot={slot}
                  value={texts[part.key]?.[slot.key]}
                  onChange={(value) => {
                    setTexts((current) => withText(current, part.key, slot, value))
                  }}
                />
              ))}
            </li>
          ))}
        </ol>
      )}
      <div className="sticky bottom-0 mt-auto flex items-center justify-end gap-2 border-t bg-card p-3">
        <Button
          type="button"
          variant="cancel"
          size="sm"
          disabled={!changed || save.isPending}
          onClick={() => {
            if (saved) setTexts(saved)
          }}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!changed || save.isPending}
          onClick={() => {
            save.mutate(texts, {
              onSuccess: () => {
                toast.success(t(`${T}.saved`, { language }))
                onSaved?.()
              },
              onError: (error) => {
                toast.error(errorText(t, error))
              },
            })
          }}
        >
          {t("common.save")}
        </Button>
      </div>
    </section>
  )
}

import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import type { AnySection, LayoutDocument } from "@/features/storefront/api/layout"
import type { EditorAction } from "@/features/storefront/layout/editor-state"
import { findSection } from "@/features/storefront/layout/sections"
import type { Opened } from "./opened"
import { sectionLabel } from "./section-meta"

const E = "storefront.editor"

/**
 * Removing a part of the page: its panel closes and a toast names it,
 * with the way to undo it.
 */
export function useRemoveSection({
  doc,
  act,
  setOpened,
  undo,
}: {
  doc: LayoutDocument
  act: (action: EditorAction) => void
  setOpened: (opened: Opened) => void
  undo: () => void
}) {
  const { t } = useTranslation()
  return (section: AnySection) => {
    const inFooter = findSection(doc, section.id)?.group === "footer"
    const { name } = sectionLabel(t, section, inFooter)
    act({ type: "remove", id: section.id })
    setOpened(null)
    toast.success(t(`${E}.row.removed`, { name }), {
      action: { label: t(`${E}.undo`), onClick: undo },
    })
  }
}

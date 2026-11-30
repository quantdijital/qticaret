import type { ComponentProps } from "react"
import { LayoutTextsPane } from "@/features/storefront/translations/layout-texts-pane"
import type { EditorPage } from "./editor-page"
import { EditorTree } from "./editor-tree"
import type { EditorTreeProps } from "./editor-tree"
import { PreviewFrame } from "./preview-frame"
import { SamplePicker } from "./sample-picker"
import type { useEditorPlace } from "./use-editor-place"

/**
 * The side panel's list: the page's parts in Turkish (the design itself);
 * in another language, the page's texts in it instead (adr/0089 Ek C5).
 */
export function EditorTreePane({
  translating,
  locale,
  onTextsSaved,
  ...tree
}: EditorTreeProps & {
  translating: boolean
  locale: string
  onTextsSaved?: (() => void) | undefined
}) {
  return translating ? (
    <LayoutTextsPane
      locale={locale}
      doc={tree.doc}
      page={tree.page}
      contentPage={tree.contentPage.id}
      // A section picked in the preview: its texts brought into view
      focus={tree.opened?.kind === "section" ? tree.opened : null}
      onSaved={onTextsSaved}
    />
  ) : (
    <EditorTree {...tree} />
  )
}

type FrameProps = ComponentProps<typeof PreviewFrame>

/**
 * The storefront showing the draft, with the sample picker on the pages
 * shown with a product or category of the shop's.
 */
export function EditorPreviewPane({
  page,
  target,
  ...frame
}: Pick<FrameProps, "preview" | "device" | "onDevice" | "notice" | "announce"> & {
  page: EditorPage
  target: ReturnType<typeof useEditorPlace>["target"]
}) {
  return (
    <PreviewFrame
      {...frame}
      sample={
        page === "home" || page === "content" ? null : (
          <SamplePicker page={page} sample={target.sample} onChange={target.choose} />
        )
      }
      missing={target.missing}
      finding={target.finding}
    />
  )
}

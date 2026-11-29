import type { ComponentProps } from "react"
import type { AdminLayout, LayoutDocument } from "@/features/storefront/api/layout"
import { LanguageSwitch } from "@/features/storefront/translations/language-switch"
import { EditorTopBar } from "./editor-top-bar"
import type { EditorTopBarProps } from "./editor-top-bar"
import { LooksMenu } from "./looks-menu"
import { DraftTools, PublishButton } from "./publish-controls"
import { SaveStatus } from "./save-status"
import type { useEditorActions } from "./use-editor-actions"

type ThemeEditorBarProps = Omit<EditorTopBarProps, "status" | "tools" | "publish" | "language"> & {
  /** Where the draft's save stands. */
  save: ComponentProps<typeof SaveStatus>
  actions: ReturnType<typeof useEditorActions>
  /** The design as last read: its revisions and the one live. */
  live: AdminLayout
  /** Whether the draft differs from what is live. */
  changed: boolean
  doc: LayoutDocument
  /** The content page worked on, if any (published with the rest). */
  editing: string | null
  /** The language edited (adr/0089 Ek C5). */
  language: ComponentProps<typeof LanguageSwitch>
}

/**
 * The theme editor's top bar with its parts filled in: the save status,
 * the looks and draft tools, the language switch and publishing.
 */
export function ThemeEditorBar({
  save,
  actions,
  live,
  changed,
  doc,
  editing,
  language,
  ...bar
}: ThemeEditorBarProps) {
  return (
    <EditorTopBar
      {...bar}
      status={<SaveStatus {...save} />}
      tools={
        <>
          <LooksMenu
            actions={actions}
            revisions={live.revisions}
            live={live.revision}
            changed={changed}
          />
          <DraftTools actions={actions} changed={changed} />
        </>
      }
      language={<LanguageSwitch {...language} />}
      publish={<PublishButton actions={actions} changed={changed} doc={doc} editing={editing} />}
    />
  )
}

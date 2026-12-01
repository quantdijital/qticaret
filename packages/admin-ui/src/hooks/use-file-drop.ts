import { useRef, useState } from "react"
import type { ClipboardEvent, DragEvent } from "react"

/**
 * Files dropped on an area or pasted into it (a screenshot from the
 * clipboard): handed on as files, nothing read here. A paste with no file
 * in it is left alone, so text pastes as text.
 */
export function useFileDrop(onFiles: (files: File[]) => void, disabled = false) {
  const [dragging, setDragging] = useState(false)
  // Entering a child fires before leaving the parent: counted, not toggled
  const depth = useRef(0)
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files")
  return {
    dragging,
    dropProps: {
      onDragEnter: (event: DragEvent) => {
        if (disabled || !carriesFiles(event)) {
          return
        }
        event.preventDefault()
        depth.current += 1
        setDragging(true)
      },
      onDragOver: (event: DragEvent) => {
        if (!disabled && carriesFiles(event)) {
          event.preventDefault()
        }
      },
      onDragLeave: () => {
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) {
          setDragging(false)
        }
      },
      onDrop: (event: DragEvent) => {
        depth.current = 0
        setDragging(false)
        if (disabled || event.dataTransfer.files.length === 0) {
          return
        }
        event.preventDefault()
        onFiles([...event.dataTransfer.files])
      },
    },
    onPaste: (event: ClipboardEvent) => {
      const files = [...event.clipboardData.files]
      if (disabled || files.length === 0) {
        return
      }
      event.preventDefault()
      onFiles(files)
    },
  }
}

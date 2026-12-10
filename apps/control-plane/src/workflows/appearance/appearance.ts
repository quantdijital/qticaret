import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { CpAppearanceImageKind, CpAppearanceSettings } from "@qticaret/types/control-plane"
import { cleanAppearanceImage } from "../../lib/appearance/images"
import type { AppearanceRow, ImageRow } from "../../modules/cp-appearance/service"
import { appearanceIn } from "../modules"
import { undoableStep } from "../undoable"

const IMAGE_SLOTS = ["logo_light_id", "logo_dark_id", "favicon_id"] as const

const saveStep = undoableStep(
  "cp-appearance-save",
  async (input: { settings: CpAppearanceSettings; actor: string }, container) => {
    const before = await appearanceIn(container).save(input.settings, input.actor)
    return { output: before, undo: { before } }
  },
  async (undo: { before: AppearanceRow | null }, container) => {
    await appearanceIn(container).restore(undo.before)
  }
)

// The last step: the images the old look named and the new one does not go (nothing after it fails)
const dropReplacedStep = createStep(
  "cp-appearance-drop-replaced",
  async (
    input: { before: AppearanceRow | null; settings: CpAppearanceSettings },
    { container }
  ) => {
    const kept = new Set(IMAGE_SLOTS.map((slot) => input.settings[slot]))
    const replaced = IMAGE_SLOTS.flatMap((slot) => {
      const id = input.before?.[slot] ?? null
      return id && !kept.has(id) ? [id] : []
    })
    return new StepResponse(await appearanceIn(container).dropUnused(replaced))
  }
)

/**
 * The control plane panel's look saved by the owner (adr/0061 Ek
 * 2026-12-10); the one before comes back for the audit. The images it no
 * longer names are dropped once it is saved.
 */
export const saveAppearanceWorkflow = createWorkflow(
  { name: "cp-appearance-save", store: false },
  (input: WorkflowData<{ settings: CpAppearanceSettings; actor: string }>) => {
    const before = saveStep(input)
    dropReplacedStep({ before, settings: input.settings })
    return new WorkflowResponse(before)
  }
)

export interface AppearanceUploadInput {
  kind: CpAppearanceImageKind
  actor: string
  /** The file as sent, base64 (a workflow's input is serialized). */
  content: string
  now: Date
}

const uploadStep = undoableStep(
  "cp-appearance-upload",
  async (input: AppearanceUploadInput, container) => {
    const clean = await cleanAppearanceImage(input.kind, Buffer.from(input.content, "base64"))
    const row = await appearanceIn(container).addImage({
      kind: input.kind,
      mimeType: clean.mimeType,
      width: clean.width,
      height: clean.height,
      data: clean.data,
      uploadedBy: input.actor,
      now: input.now,
    })
    return { output: row, undo: row.id }
  },
  async (id: string, container) => {
    await appearanceIn(container).dropImage(id)
  }
)

/**
 * A logo or the site icon uploaded by the owner (adr/0061 Ek 2026-12-10):
 * checked by its bytes, drawn again without its metadata and kept, not yet
 * chosen, until a saved look names it. No run record: its input is the file.
 */
export const uploadAppearanceImageWorkflow = createWorkflow(
  { name: "cp-appearance-upload", store: false },
  (input: WorkflowData<AppearanceUploadInput>) => new WorkflowResponse<ImageRow>(uploadStep(input))
)

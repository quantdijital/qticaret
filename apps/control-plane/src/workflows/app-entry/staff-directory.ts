import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { DirectorySet } from "../../modules/staff-directory/service"
import { staffDirectoryIn } from "../modules"
import { undoableStep } from "../undoable"

export interface ReplaceDirectoryInput {
  tenant_id: string
  /** The staff e-mails' keyed hashes (`directoryEmailHash`): never an address. */
  email_hashes: string[]
  /** The report's own time, ISO (an older report never replaces a newer one). */
  reported_at: string
}

export interface ReplaceDirectoryOutput {
  replaced: boolean
  added: number
  removed: number
  /** Of the added, how many another shop's set already names. */
  shared: number
}

interface Undo {
  tenant_id: string
  previous: DirectorySet | null
}

const replaceStep = undoableStep(
  "cp-staff-directory-replace",
  async (
    input: ReplaceDirectoryInput,
    container
  ): Promise<{ output: ReplaceDirectoryOutput; undo: Undo | null }> => {
    const result = await staffDirectoryIn(container).replaceSet(input.tenant_id, {
      email_hashes: input.email_hashes,
      reported_at: input.reported_at,
    })
    if (!result.replaced) {
      return { output: { replaced: false, added: 0, removed: 0, shared: 0 }, undo: null }
    }
    return {
      output: {
        replaced: true,
        added: result.added,
        removed: result.removed,
        shared: result.shared,
      },
      undo: { tenant_id: input.tenant_id, previous: result.previous },
    }
  },
  async (undo: Undo | null, container) => {
    if (undo) {
      await staffDirectoryIn(container).restoreSet(undo.tenant_id, undo.previous)
    }
  }
)

/**
 * A shop's staff directory replaced with its signed report (adr/0094 Ek
 * 2026-12-11 §5), after the route checked the signature, the schema, the
 * shop and the time and turned every address into its keyed hash.
 * Hashes only, and no execution record is kept anyway (`store: false`).
 */
export const replaceStaffDirectoryWorkflow = createWorkflow(
  { name: "cp-staff-directory-replace", store: false },
  (input: WorkflowData<ReplaceDirectoryInput>) => new WorkflowResponse(replaceStep(input))
)

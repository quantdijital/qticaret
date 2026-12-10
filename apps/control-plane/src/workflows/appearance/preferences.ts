import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"
import type { WorkflowData } from "@medusajs/framework/workflows-sdk"
import type { CpThemeMode } from "@qticaret/types/control-plane"
import { CP_THEME_MODES } from "@qticaret/types/control-plane"
import { undoableStep } from "../undoable"

type Container = Pick<MedusaContainer, "resolve">

/** Where a member's own light or dark is kept: their user's metadata, under this key. */
export const COLOR_MODE_KEY = "cp_color_mode"

/** A member's own choice as stored; null (none, or anything unknown) follows the platform. */
export function colorModeOf(
  metadata: Record<string, unknown> | null | undefined
): CpThemeMode | null {
  const value = metadata?.[COLOR_MODE_KEY]
  return (CP_THEME_MODES as readonly unknown[]).includes(value) ? (value as CpThemeMode) : null
}

async function writeMode(container: Container, userId: string, mode: CpThemeMode | null) {
  const users = container.resolve(Modules.USER)
  const [user] = await users.listUsers({ id: userId }, { select: ["id", "metadata"], take: 1 })
  const before = colorModeOf(user?.metadata)
  // Medusa merges metadata into what is there: only this key changes
  await users.updateUsers({ id: userId, metadata: { [COLOR_MODE_KEY]: mode } })
  return before
}

const colorModeStep = undoableStep(
  "cp-color-mode",
  async (input: { userId: string; colorMode: CpThemeMode | null }, container) => {
    const before = await writeMode(container, input.userId, input.colorMode)
    return { output: { before }, undo: { userId: input.userId, mode: before } }
  },
  async (undo: { userId: string; mode: CpThemeMode | null }, container) => {
    await writeMode(container, undo.userId, undo.mode)
  }
)

/** A member's own light, dark or system (adr/0061 Ek 2026-12-10); the one before comes back. */
export const setColorModeWorkflow = createWorkflow(
  { name: "cp-color-mode", store: false },
  (input: WorkflowData<{ userId: string; colorMode: CpThemeMode | null }>) =>
    new WorkflowResponse(colorModeStep(input))
)

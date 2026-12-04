import type { MedusaContainer } from "@medusajs/framework/types"
import { TurnData } from "../../../lib/ai/chat/datasets"
import type { ChatToolContext } from "../../../lib/ai/chat/tools/types"
import type { StaffRole } from "../../../lib/staff/permissions"

/** A chat tool's context over a fake container: each key resolves to what `services` holds. */
export function readContext(
  services: Record<string, unknown>,
  options: { role?: StaffRole; resultBudget?: number } = {}
): ChatToolContext {
  return {
    role: options.role ?? "owner",
    locale: "tr",
    screens: [],
    scope: {
      resolve: (key: string) => {
        if (!(key in services)) {
          throw new Error(`unexpected resolve: ${key}`)
        }
        return services[key]
      },
    } as unknown as MedusaContainer,
    turn: new TurnData(),
    resultBudget: options.resultBudget ?? 10_000,
    user_id: "user_1",
    zone: "Europe/Istanbul",
  }
}

/** The model's view of a result as one text: what a test looks for personal data in. */
export const modelText = (output: { model: unknown }): string => JSON.stringify(output.model)

/** A dataset of the turn by its name (the panel's rows, before the model's view). */
export function datasetNamed(context: ChatToolContext, name: string) {
  return context.turn
    .refs()
    .map((ref) => context.turn.get(ref))
    .find((dataset) => dataset?.name === name)
}

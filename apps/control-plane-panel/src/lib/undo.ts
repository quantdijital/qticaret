import type { TFunction } from "i18next"
import { toast } from "sonner"
import type { Result } from "@qticaret/admin-ui/patterns/result-line"
import { errorText } from "./errors"
import { isStepUpCancelled } from "./step-up"

/**
 * A result whose undo says why it did not go (the control plane's refusal
 * as a toast; a step-up left is no failure). The result line keeps its
 * undo then, to try again.
 */
export function guarded(t: TFunction, result: Result): Result {
  const undo = result.undo
  if (!undo) {
    return result
  }
  return {
    text: result.text,
    undo: async () => {
      try {
        await undo()
      } catch (error) {
        if (!isStepUpCancelled(error)) {
          toast.error(errorText(t, error))
        }
        throw error
      }
    },
  }
}

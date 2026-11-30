import { AI_FACT_MAX_LENGTHS, entityFacts } from "../../../lib/ai/facts"
import type { FactsContainer } from "../../../lib/ai/facts"
import { buildPrompt } from "../../../lib/ai/prompt"
import { factLengthsOf } from "../../../lib/ai/registry/tasks"
import type { AiTask } from "../../../lib/ai/registry/tasks"
import { sentFigures } from "./campaign-input"
import type { TaskInput, TaskInputInput } from "./task-input"

/**
 * An order e-mail's block words (docs/27 M3c): the message and the block's
 * saved words (lib/ai/facts/message.ts), held on the server beside the
 * prompt as a bulk e-mail's are: the figures the data holds, the only ones
 * a text may write. Nothing of the order, its customer or a sample.
 */
export async function messageInput(
  container: FactsContainer,
  task: AiTask,
  instruction: string,
  input: Pick<TaskInputInput, "entity_type" | "entity_id">
): Promise<TaskInput> {
  const { fields, maxLengths } = await entityFacts(container, input.entity_type, input.entity_id)
  const prompt = buildPrompt({
    instruction,
    fields,
    maxLengths: factLengthsOf(task, { ...AI_FACT_MAX_LENGTHS, ...maxLengths }),
  })
  return {
    system: prompt.system,
    data: prompt.data,
    image_file_id: null,
    allowed: null,
    campaign: { kind: "campaign", numbers: sentFigures(prompt.data), sms: null },
  }
}

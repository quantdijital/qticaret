import type { CampaignAllowed } from "../../../lib/ai/campaign-text"
import type { AiImageInput, TextConnector } from "../../../lib/ai/connectors/types"
import { isPostDraftAllowed } from "../../../lib/ai/post-draft"
import type { PostDraftAllowed } from "../../../lib/ai/post-draft"
import { isAttributeAllowed } from "../../../lib/ai/product-attributes"
import type { AttributeAllowed } from "../../../lib/ai/product-attributes"
import type { CardAllowed } from "../../../lib/ai/product-card"
import { isFaqAllowed } from "../../../lib/ai/product-faq"
import type { FaqAllowed } from "../../../lib/ai/product-faq"
import { isPickAllowed, isPickTask } from "../../../lib/ai/product-picks"
import type { PickAllowed } from "../../../lib/ai/product-picks"
import type { PromptMessages } from "../../../lib/ai/prompt"
import type { AiTask } from "../../../lib/ai/registry/tasks"
import { isCampaignTask, isMessageWordsTask, runCampaignTask } from "../../../lib/ai/run-campaign"
import {
  runAttributesTask,
  runCardTask,
  runFaqTask,
  runPickTask,
  runPostDraftTask,
  runTranslationTask,
} from "../../../lib/ai/run-card"
import { runTextTask } from "../../../lib/ai/run-text"
import type { TextTaskResult } from "../../../lib/ai/run-text"
import { isTranslationAllowed } from "../../../lib/ai/translation"
import type { TranslationAllowed } from "../../../lib/ai/translation"

/** The lists a task's answer is held against, read on the server (task-input). */
export type GatedAllowed =
  CardAllowed | PickAllowed | AttributeAllowed | FaqAllowed | PostDraftAllowed | TranslationAllowed

export interface GatedRunInput {
  connector: TextConnector
  task: AiTask
  prompt: PromptMessages
  allowed: GatedAllowed | null
  campaign: CampaignAllowed | null
  images: readonly AiImageInput[] | undefined
  /** A second call, when no candidate passed (a free-text task only). */
  mayCorrect: () => Promise<boolean>
}

/**
 * One call and its task's own gate (adr/0071 §8.6): a product card, a pick,
 * a translation… is read against its closed schema and the shop's lists,
 * never as free text; a list missing for its task lets nothing through.
 * The free-text tasks go through `runTextTask`, the only one that corrects.
 */
export function runGatedTask(input: GatedRunInput): Promise<TextTaskResult> {
  const { connector, task, prompt, allowed } = input
  const withImages = input.images === undefined ? {} : { images: input.images }
  if (task.gate === "translation") {
    return runTranslationTask({
      connector,
      task,
      prompt,
      // No segments read for this call: nothing passes (lib/ai/translation.ts)
      allowed: isTranslationAllowed(allowed) ? allowed : { kind: "translation", segments: {} },
    })
  }
  if (isCampaignTask(task) || isMessageWordsTask(task)) {
    return runCampaignTask({
      connector,
      task,
      prompt,
      // No limits read for this task: no figure is allowed, an SMS has no end counted
      allowed: input.campaign ?? { kind: "campaign", numbers: [], sms: null },
    })
  }
  if (task.gate === "product_card") {
    return runCardTask({
      connector,
      task,
      prompt,
      allowed:
        allowed &&
        !isPickAllowed(allowed) &&
        !isAttributeAllowed(allowed) &&
        !isFaqAllowed(allowed) &&
        !isPostDraftAllowed(allowed) &&
        !isTranslationAllowed(allowed)
          ? allowed
          : { categories: [], attributes: [] },
      ...withImages,
    })
  }
  if (task.gate === "post_draft") {
    return runPostDraftTask({
      connector,
      task,
      prompt,
      // No list read for this task: no link is offered, the gate still holds the text
      allowed: isPostDraftAllowed(allowed) ? allowed : { kind: "post_draft", choices: [] },
    })
  }
  if (task.gate === "product_faq") {
    return runFaqTask({
      connector,
      task,
      prompt,
      // No list read for this task: nothing is held against, the gate still is
      allowed: isFaqAllowed(allowed) ? allowed : { kind: "product_faq", published: [] },
    })
  }
  if (task.gate === "product_attributes") {
    return runAttributesTask({
      connector,
      task,
      prompt,
      // No list read for this task: nothing it names is allowed
      allowed: isAttributeAllowed(allowed)
        ? allowed
        : { kind: "product_attributes", attributes: [] },
      ...withImages,
    })
  }
  if (isPickTask(task)) {
    return runPickTask({
      connector,
      task,
      prompt,
      // No list read for this task: nothing it names is allowed
      allowed:
        isPickAllowed(allowed) && allowed.kind === task.gate
          ? allowed
          : { kind: task.gate, choices: [], taken: [] },
    })
  }
  return runTextTask({ connector, task, prompt, mayCorrect: input.mayCorrect, ...withImages })
}

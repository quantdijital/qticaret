import type { MedusaContainer } from "@medusajs/framework/types"
import { errorSummary, logger } from "../lib/logging"
import { forEachOrderChannel } from "../workflows/marketplace/orders-run"
import { purgeOldQuestions } from "../workflows/marketplace/questions-reads"
import { pollQuestionsLocked } from "../workflows/marketplace/questions-sync"

/**
 * Every channel's customer questions read every fifteen minutes
 * (entegrator-ozellikleri.md §7.1, T-P9): new ones ring the bell grouped,
 * our answers' outcomes are settled. Runs while the channel is paused and
 * through the plan's grace; one run a channel at a time (its questions
 * key). Questions past their retention (a year after asked) are dropped.
 */
export default async function marketplaceQuestionsPoll(container: MedusaContainer) {
  await forEachOrderChannel(container, "questions", async (channel, adapter) => {
    await pollQuestionsLocked(container, channel, adapter)
  })
  try {
    await purgeOldQuestions(container)
  } catch (error) {
    logger.warn({ event: "marketplaces.questions_purge_failed", err: errorSummary(error) })
  }
}

export const config = {
  name: "marketplace-questions-poll",
  schedule: "*/15 * * * *",
}

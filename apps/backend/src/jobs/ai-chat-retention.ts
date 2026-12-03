import type { MedusaContainer } from "@medusajs/framework/types"
import { logger } from "../lib/logging"
import { AI_CHAT_MODULE } from "../modules/ai-chat"
import type AiChatModuleService from "../modules/ai-chat/service"

/** A chat conversation is kept this long after it was last touched (adr/0093 §5). */
export const AI_CHAT_RETENTION_DAYS = 365

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * adr/0093 §5 (docs/kvkk-envanter.md §4): chat conversations nobody has
 * touched for a year go, with their messages. Counts only in the log.
 */
export default async function aiChatRetention(container: MedusaContainer) {
  const before = new Date(Date.now() - AI_CHAT_RETENTION_DAYS * DAY_MS)
  const removed = await container.resolve<AiChatModuleService>(AI_CHAT_MODULE).prune(before)
  if (removed > 0) {
    logger.info({ event: "ai_chat.pruned", conversations: removed })
  }
}

export const config = {
  name: "ai-chat-retention",
  schedule: "20 4 * * *",
}

import { Module } from "@medusajs/framework/utils"
import AiChatModuleService from "./service"

/** The chat page's stored conversations and messages (adr/0093 §5). */
export const AI_CHAT_MODULE = "ai_chat"

export default Module(AI_CHAT_MODULE, { service: AiChatModuleService })

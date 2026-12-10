import { createContext, useContext } from "react"

/**
 * What an action card needs of the page around it: the open conversation
 * (its cache takes the card's new state and the outcome's reply), and the
 * box at the foot, where "Yeniden iste" puts the person's words back
 * without sending them.
 */
export interface ChatActions {
  conversationId: string | null
  /** Puts words in the box, the caret at their end; nothing is sent. */
  prefill: (text: string) => void
}

const NONE: ChatActions = { conversationId: null, prefill: () => undefined }

export const ChatActionsContext = createContext<ChatActions>(NONE)

export const useChatActions = (): ChatActions => useContext(ChatActionsContext)

import { useState } from "react"
import { AssistantEnableCard } from "./assistant-enable-card"
import { closeInvite, inviteClosed, useAssistantOffer } from "./assistant-offer"

/**
 * The dashboard's invitation to turn the AI chat on (2026-12-03): the
 * owner's, while it is off, until closed once (remembered in the browser).
 */
export function AssistantInvite() {
  const offer = useAssistantOffer()
  const [closed, setClosed] = useState(inviteClosed)
  if (!offer || closed) {
    return null
  }
  return (
    <AssistantEnableCard
      onClose={() => {
        closeInvite()
        setClosed(true)
      }}
    />
  )
}

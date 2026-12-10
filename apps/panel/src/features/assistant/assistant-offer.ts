import { useStaff } from "@/features/auth/api/staff"
import { useFeatureState } from "@/features/settings/api/features"
import { AI_ASSISTANT_FLAG } from "./assistant-state"

/**
 * Whether the panel offers to turn the AI chat on (2026-12-03): only to
 * the owner, who alone may turn it on (adr/0079 §8; the server refuses
 * anyone else), and only while it is off. Unknown (loading) is no.
 */
export function useAssistantOffer(): boolean {
  const role = useStaff()?.role
  const enabled = useFeatureState(AI_ASSISTANT_FLAG)
  return role === "owner" && enabled === false
}

/** Where the browser remembers the dashboard's invitation was closed: once, for good. */
export const ASSISTANT_INVITE_KEY = "qt.panel.ai.assistant.invite.closed"

export function inviteClosed(): boolean {
  try {
    return window.localStorage.getItem(ASSISTANT_INVITE_KEY) === "1"
  } catch {
    return false
  }
}

export function closeInvite(): void {
  try {
    window.localStorage.setItem(ASSISTANT_INVITE_KEY, "1")
  } catch {
    // A browser that keeps nothing: closed for this visit only
  }
}

import { createFileRoute, redirect } from "@tanstack/react-router"
import { AI_MOVED_PARTS } from "@/features/extensions/moved"
import { settingsTabSearch } from "@/features/settings/tab-search"

// Ayarlar > Yapay zekâ is the AI extensions' pages now (2026-12-12): the notes are the
// panel assistant's, the writing guidance and scenes AI writing's, the use the credits'
export const Route = createFileRoute("/_auth/settings/ai")({
  validateSearch: settingsTabSearch,
  beforeLoad: ({ search }) => {
    const id = AI_MOVED_PARTS[search.part ?? ""] ?? "ai_assistant"
    throw redirect({ to: "/extensions/$id", params: { id }, search: { part: "setup" } })
  },
})

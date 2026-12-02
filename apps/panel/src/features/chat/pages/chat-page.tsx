import { useQuery } from "@tanstack/react-query"
import { useNavigate, useParams } from "@tanstack/react-router"
import { PanelLeft, SquarePen } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { EmptyState, ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@qticaret/admin-ui/ui/sheet"
import { AI_ASSISTANT_FLAG } from "@/features/assistant/assistant-state"
import { useFeatureState } from "@/features/settings/api/features"
import { conversationQuery } from "../api/queries"
import { ChatComposer } from "../components/chat-composer"
import { ChatEmpty } from "../components/chat-empty"
import { ChatThread } from "../components/chat-thread"
import { ConversationList } from "../components/conversation-list"
import { useChatTurn } from "../use-chat-turn"

const isNotFound = (error: unknown) => (error as { status?: unknown } | null)?.status === 404

/**
 * The chat page: the asker's conversations on the left (a drawer on a
 * phone), the open one's thread beside it with the box fixed at its foot.
 * A new chat starts empty with example questions; its first answer moves
 * the address to the conversation the server made. Nothing is drawn while
 * the shop's assistant flag is off.
 */
export function ChatPage() {
  const { t } = useTranslation()
  const on = useFeatureState(AI_ASSISTANT_FLAG)
  if (on === undefined) {
    return null
  }
  if (!on) {
    return <EmptyState text={t("ai.chat.off")} />
  }
  return <ChatWorkspace />
}

function ChatWorkspace() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const params: { conversationId?: string } = useParams({ strict: false })
  const openId = params.conversationId ?? null
  const mobile = useIsMobile()
  const [drawer, setDrawer] = useState(false)

  const open = (id: string | null) => {
    setDrawer(false)
    void (id === null
      ? navigate({ to: "/chat" })
      : navigate({ to: "/chat/$conversationId", params: { conversationId: id } }))
  }

  const turn = useChatTurn({
    openId,
    onCreated: (conversation) => {
      open(conversation.id)
    },
  })
  const detail = useQuery({ ...conversationQuery(openId ?? ""), enabled: openId !== null })

  const list = (
    <ConversationList
      openId={openId}
      onOpen={open}
      onNew={() => {
        turn.forget()
        open(null)
      }}
      onDeleted={(id) => {
        if (id === openId) {
          open(null)
        }
      }}
    />
  )
  const startNew = () => {
    turn.forget()
    open(null)
  }
  const fresh = openId === null && !turn.pending && !turn.failed
  const title = openId === null ? t("ai.chat.newChat") : (detail.data?.conversation.title ?? "")
  // The tab names the open conversation: "Kasım satışları · Sohbet · Mağaza"
  const named = openId === null ? "" : (detail.data?.conversation.title ?? "")
  useDocumentTitle(named === "" ? t("ai.chat.title") : `${named} · ${t("ai.chat.title")}`)

  return (
    <div className="flex h-[calc(100svh-var(--layout-topbar-height)-3rem)] min-h-[26rem] overflow-hidden rounded-lg border bg-card text-card-foreground lg:h-[calc(100svh-var(--layout-topbar-height)-4rem)]">
      {mobile ? (
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent side="left" className="w-[85%] gap-0 p-0 pt-12">
            <SheetTitle className="sr-only">{t("ai.chat.list")}</SheetTitle>
            <SheetDescription className="sr-only">{t("ai.chat.greetingText")}</SheetDescription>
            {list}
          </SheetContent>
        </Sheet>
      ) : (
        <aside className="w-72 shrink-0 border-r bg-background/50">{list}</aside>
      )}
      <section aria-label={t("ai.chat.title")} className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-1 border-b px-2 md:px-4">
          {mobile ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("ai.chat.openList")}
              onClick={() => {
                setDrawer(true)
              }}
            >
              <PanelLeft aria-hidden="true" />
            </Button>
          ) : null}
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h2>
          {mobile && openId !== null ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("ai.chat.newChat")}
              onClick={() => {
                turn.forget()
                open(null)
              }}
            >
              <SquarePen aria-hidden="true" />
            </Button>
          ) : null}
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {fresh ? (
            <ChatEmpty onAsk={turn.send} />
          ) : openId !== null && detail.isPending ? (
            <div className="mx-auto w-full max-w-3xl px-4 py-6">
              <LoadingRows rows={4} />
            </div>
          ) : openId !== null && detail.isError ? (
            <div className="mx-auto w-full max-w-3xl px-4 py-6">
              {isNotFound(detail.error) ? (
                <EmptyState
                  text={t("ai.chat.notFound")}
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        open(null)
                      }}
                    >
                      {t("ai.chat.newChat")}
                    </Button>
                  }
                />
              ) : (
                <ErrorState
                  text={t("ai.chat.loadError")}
                  onRetry={() => {
                    void detail.refetch()
                  }}
                />
              )}
            </div>
          ) : (
            <ChatThread
              messages={detail.data?.messages ?? []}
              pending={turn.pending}
              failed={turn.failed}
              onRetry={turn.retry}
              onNew={startNew}
              waiting={turn.waiting}
              onAsk={turn.send}
            />
          )}
        </div>
        {openId !== null && detail.isError ? null : (
          <ChatComposer
            waiting={turn.waiting}
            focusKey={openId ?? "new"}
            onSend={(text) => {
              turn.send(text)
            }}
          />
        )}
      </section>
    </div>
  )
}

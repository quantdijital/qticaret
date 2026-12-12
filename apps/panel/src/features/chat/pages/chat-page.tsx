import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { useNavigate, useParams } from "@tanstack/react-router"
import { ArrowDown } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useDocumentTitle } from "@qticaret/admin-ui/hooks/use-document-title"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { EmptyState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { AiCreditsLeft } from "@/features/ai/components/ai-credits-left"
import { AI_ASSISTANT_FLAG } from "@/features/assistant/assistant-state"
import { useFeatureState } from "@/features/settings/api/features"
import { useStoreName } from "@/features/settings/api/store"
import { ChatActionsContext } from "../actions/chat-actions-context"
import { conversationQuery, conversationsQuery, loadedConversations } from "../api/queries"
import { ChatComposer } from "../components/chat-composer"
import { ChatHeader } from "../components/chat-header"
import { ChatHistorySheet } from "../components/chat-history-sheet"
import { ChatLoadFailed } from "../components/chat-load-failed"
import { ChatPhoneBar } from "../components/chat-phone-bar"
import { ChatEmpty } from "../components/chat-empty"
import { ChatThread } from "../components/chat-thread"
import { ConversationList } from "../components/conversation-list"
import { ThreadSkeleton } from "../components/thread-skeleton"
import { useAskFromAddress } from "../use-ask-from-address"
import { useChatTurn } from "../use-chat-turn"
import { useHandedQuestion } from "../use-handed-question"
import { useHistoryOpen } from "../use-history-open"
import { useThreadScroll } from "../use-thread-scroll"
import { useWelcomeLight } from "../use-welcome-light"

/** A question a link asks once (`?q=`, a key of the closed list), and how it leaves the address. */
interface Ask {
  ask?: string | undefined
  onAsked?: (() => void) | undefined
}

/**
 * The chat page, as ChatGPT and Claude lay it out: the page's sheet edge
 * to edge with no frame of its own, the asker's conversations in a
 * plain column on the left that folds away (a drawer on narrower screens
 * and a sheet on a phone), one centred column of messages and the box at
 * its foot. A new chat is a greeting with the box under it; its first
 * answer moves the address to the conversation the server made. Nothing
 * is drawn while the shop's assistant flag is off.
 */
export function ChatPage({ ask, onAsked }: Ask = {}) {
  const { t } = useTranslation()
  const on = useFeatureState(AI_ASSISTANT_FLAG)
  // Off: a link's question is not sent, and leaves the address all the same
  useEffect(() => {
    if (on === false && ask !== undefined) {
      onAsked?.()
    }
    // On the flag's answer and the key's arrival only: `onAsked` is new every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, ask])
  if (on === undefined) {
    return null
  }
  if (!on) {
    return <EmptyState text={t("ai.chat.off")} />
  }
  return <ChatWorkspace ask={ask} onAsked={onAsked} />
}

function ChatWorkspace({ ask, onAsked }: Ask) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const params: { conversationId?: string } = useParams({ strict: false })
  const openId = params.conversationId ?? null
  const mobile = useIsMobile()
  const [drawer, setDrawer] = useState(false)
  const history = useHistoryOpen()
  // Docked beside the thread on a wide screen; a drawer otherwise
  const drawn = history.docked && history.open
  const shopName = useStoreName()
  // Words a card or an example hands to the box; a new object each time, so the same words twice count
  const [prefill, setPrefill] = useState<{ text: string } | null>(null)
  const actions = useMemo(
    () => ({
      conversationId: openId,
      prefill: (text: string) => {
        setPrefill({ text })
      },
    }),
    [openId]
  )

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
  useAskFromAddress(ask, openId, turn.send, onAsked ?? (() => undefined))
  // The side assistant's "Sohbette aç": its question waits in the box, unsent
  const handed = useHandedQuestion()
  const detail = useQuery({ ...conversationQuery(openId ?? ""), enabled: openId !== null })

  const startNew = () => {
    turn.forget()
    open(null)
  }
  const list = (
    <ConversationList
      openId={openId}
      onOpen={open}
      onNew={startNew}
      onDeleting={(id) => {
        if (id === openId) {
          open(null)
        }
      }}
    />
  )
  const fresh = openId === null && !turn.pending && !turn.failed
  // While the conversation loads, its title as the list has it
  const listed = useInfiniteQuery(conversationsQuery())
  const named =
    openId === null
      ? ""
      : (detail.data?.conversation.title ??
        loadedConversations(listed.data).find((each) => each.id === openId)?.title ??
        "")
  const title = openId === null ? t("ai.chat.newChat") : named
  const {
    ref: scrollRef,
    away,
    toBottom,
  } = useThreadScroll({
    threadKey: openId,
    count: detail.data?.messages.length ?? 0,
    pending: turn.pending !== null,
    failed: turn.failed !== null,
    steps: turn.pending?.steps.length ?? 0,
  })
  // A new chat on a wide screen holds the box in its middle; a phone keeps it at the foot
  const centred = fresh && !mobile
  const light = useWelcomeLight(fresh)
  const composer = (
    <ChatComposer
      key={handed?.key ?? 0}
      initialDraft={handed?.text}
      waiting={turn.waiting}
      focusKey={openId ?? "new"}
      prefill={prefill}
      centred={centred}
      tools={<AiCreditsLeft />}
      onSend={(text) => {
        turn.send(text)
      }}
    />
  )
  // The tab names the open conversation: "Kasım satışları · Sohbet · Mağaza"
  useDocumentTitle(named === "" ? t("ai.chat.title") : `${named} · ${t("ai.chat.title")}`)

  return (
    <div
      className={cn(
        // The sheet's whole room under the top bar: the page's padding taken back, no border
        "flex h-[calc(100svh-var(--layout-topbar-height)-1rem-var(--sab))] min-h-[26rem] grow-0 overflow-hidden md:-mx-(--page-padding) md:-my-6 md:rounded-b-xl lg:-mx-(--page-padding-wide) lg:-my-8",
        // A phone: everything between the top bar and the keyboard (or the screen's foot), no
        // frame, the box at its foot (spec §9; `--kb` from the shell's keyboard hook)
        "max-md:fixed max-md:inset-x-0 max-md:top-[calc(var(--mobile-bar-height)+var(--sat,0px))] max-md:bottom-(--kb) max-md:z-10 max-md:h-auto max-md:min-h-0 max-md:rounded-none max-md:border-0 max-md:bg-background"
      )}
    >
      {mobile ? (
        <ChatPhoneBar
          title={title === "" ? t("ai.chat.title") : title}
          onHistory={() => {
            setDrawer(true)
          }}
          onNew={startNew}
        />
      ) : null}
      {!history.docked ? (
        <ChatHistorySheet open={drawer} onOpenChange={setDrawer} mobile={mobile}>
          {list}
        </ChatHistorySheet>
      ) : drawn ? (
        <aside className="w-64 shrink-0 bg-muted/40 xl:w-72">{list}</aside>
      ) : null}
      <section
        aria-label={t("ai.chat.title")}
        // `isolate`: the welcome's light sits under the section's own parts, never over them
        className="relative isolate flex min-w-0 flex-1 flex-col"
      >
        {/* A new chat's soft light behind the greeting and the box (docs/18 §4.4: the one
            glow allowed); it fades as the first message goes, never under a conversation */}
        <div
          ref={light}
          aria-hidden="true"
          data-ai-welcome-light=""
          className="ai-welcome-light"
          data-off={fresh ? undefined : ""}
        />
        {mobile ? null : (
          <ChatHeader
            history={history}
            // The docked column has its own "Yeni sohbet" row; folded or a drawer, this icon
            showNew={!drawn}
            onDrawer={() => {
              setDrawer(true)
            }}
            onNew={startNew}
          />
        )}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            {fresh ? (
              <ChatEmpty
                onAsk={turn.send}
                onDraft={actions.prefill}
                onOpen={open}
                shopName={shopName}
                composer={centred ? composer : null}
              />
            ) : openId !== null && detail.isPending ? (
              <ThreadSkeleton />
            ) : openId !== null && detail.isError ? (
              <ChatLoadFailed
                error={detail.error}
                onNew={() => {
                  open(null)
                }}
                onRetry={() => {
                  void detail.refetch()
                }}
              />
            ) : (
              <ChatActionsContext.Provider value={actions}>
                <ChatThread
                  messages={detail.data?.messages ?? []}
                  pending={turn.pending}
                  failed={turn.failed}
                  onRetry={turn.retry}
                  onNew={startNew}
                  waiting={turn.waiting}
                  onAsk={turn.send}
                  stepsOf={turn.stepsOf}
                />
              </ChatActionsContext.Provider>
            )}
          </div>
          {away ? (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={t("ai.chat.toBottom")}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background shadow-md"
              onClick={toBottom}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
          ) : null}
        </div>
        {(openId !== null && detail.isError) || centred ? null : composer}
      </section>
    </div>
  )
}

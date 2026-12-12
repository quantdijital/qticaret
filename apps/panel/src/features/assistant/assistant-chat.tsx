import { useNavigate } from "@tanstack/react-router"
import { MessagesSquare, SquarePen, X } from "lucide-react"
import { useEffect, useId, useRef } from "react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { AiSparkle } from "@qticaret/admin-ui/ui/ai-sparkle"
import { useAiReveal, useFreshFrom } from "@qticaret/admin-ui/hooks/use-ai-reveal"
import { useCurrentUser } from "@/features/auth/api/me"
import { ChainOfThoughtLive } from "@/features/chat/elements/chain-of-thought"
import { Message, MessageAction, MessageContent } from "@/features/chat/elements/message"
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from "@/features/chat/elements/prompt-input"
import { Suggestion, Suggestions } from "@/features/chat/elements/suggestion"
import { useComposerDictation } from "@/features/chat/dictation/use-composer-dictation"
import { handOffQuestion } from "@/features/chat/prefill"
import { AssistantMessageView } from "./assistant-message"
import { useAssistant } from "./assistant-state"
import { assistantFailureText } from "./failure-text"
import { exampleSetOf } from "./open-screen"

const EXAMPLES = ["one", "two", "three"] as const

interface AssistantChatProps {
  /** The title's element id: the region or dialog is named by it. */
  titleId: string
  /** Mobile: the dialog's own title element. */
  title?: ReactNode
}

/**
 * The conversation (adr/0079 §9), in the chat page's own parts (message,
 * steps, suggestions, prompt input): a header with the full chat, "Yeni
 * sohbet" and close, the messages, three example questions for the open
 * screen while empty, and the box at the foot with the standing hint
 * about personal data. New messages are read out politely.
 */
export function AssistantChat({ titleId, title }: AssistantChatProps) {
  const { t } = useTranslation()
  const assistant = useAssistant()
  const navigate = useNavigate()
  const userId = useCurrentUser()?.id ?? null
  const { messages, pending, error, draft, setDraft, send } = assistant
  const hintId = useId()
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const set = exampleSetOf(assistant.screen)
  // A reply that lands while the panel is open comes in by sentence (one from before never does)
  const freshFrom = useFreshFrom(messages.length, undefined)
  const newest = messages.length - 1
  const revealing = useAiReveal(
    newest >= freshFrom && messages[newest]?.role === "assistant" ? String(newest) : null
  )

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [messages.length, pending, error])

  useEffect(() => {
    box.current?.focus()
  }, [])

  const voice = useComposerDictation(draft, setDraft, pending)

  const submit = () => {
    voice.beforeSend()
    send(draft)
  }

  // "Sohbette aç": the question waits in the chat page's box; the person sends it
  const openInChat = (question: string) => {
    handOffQuestion(question, userId)
    assistant.setOpen(false)
    void navigate({ to: "/chat" })
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-[var(--layout-topbar-height)] shrink-0 items-center gap-0.5 border-b pr-2 pl-3">
        <AiSparkle className="mr-1.5 size-4" />
        {title ?? (
          <h2 id={titleId} className="flex-1 text-[15px] font-semibold">
            {t("ai.assistant.title")}
          </h2>
        )}
        {/* The full-page chat about the shop's data: the same flag, a page of its own */}
        <MessageAction
          label={t("ai.chat.openInChat")}
          className="ml-auto size-8"
          onClick={() => {
            assistant.setOpen(false)
            void navigate({ to: "/chat" })
          }}
        >
          <MessagesSquare aria-hidden="true" />
        </MessageAction>
        <MessageAction
          label={t("ai.assistant.newChat")}
          className="size-8"
          disabled={messages.length === 0 && !pending}
          onClick={assistant.reset}
        >
          <SquarePen aria-hidden="true" />
        </MessageAction>
        <MessageAction
          label={t("ai.assistant.close")}
          className="size-8"
          onClick={() => {
            assistant.setOpen(false)
          }}
        >
          <X aria-hidden="true" />
        </MessageAction>
      </div>

      <div
        role="log"
        aria-live="polite"
        aria-label={t("ai.assistant.log")}
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-5"
      >
        {messages.length === 0 && !pending ? (
          <div className="flex flex-1 flex-col justify-end gap-4 pb-1">
            <p className="text-[15px] leading-6 font-medium text-balance">
              {t("ai.assistant.emptyTitle")}
            </p>
            <Suggestions
              role="group"
              aria-label={t("ai.assistant.examplesLabel")}
              className="flex-col items-start"
            >
              {EXAMPLES.map((which) => {
                const question = t(`ai.assistant.examples.${set}.${which}`)
                return (
                  <Suggestion
                    key={which}
                    className="rounded-2xl text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      send(question)
                    }}
                  >
                    {question}
                  </Suggestion>
                )
              })}
            </Suggestions>
          </div>
        ) : null}
        {messages.map((message, index) => (
          <AssistantMessageView
            key={index}
            message={message}
            reveal={revealing && index === newest}
            onOpenInChat={openInChat}
          />
        ))}
        {pending ? (
          <Message from="assistant">
            <MessageContent>
              <ChainOfThoughtLive steps={[]} current={t("ai.assistant.thinking")} />
            </MessageContent>
          </Message>
        ) : null}
        {error && !pending ? (
          <p className="rounded-lg bg-destructive/5 px-3 py-2 text-sm text-destructive-text">
            {assistantFailureText(t, error)}
          </p>
        ) : null}
        <div ref={end} />
      </div>

      <PromptInput onSubmit={submit} className="p-3 pt-1">
        <PromptInputTextarea
          ref={box}
          value={draft}
          maxLength={2000}
          aria-label={t("ai.assistant.placeholder")}
          aria-describedby={hintId}
          title={t("ai.assistant.hint")}
          placeholder={t("ai.assistant.placeholder")}
          className="max-h-40 min-h-10 pt-2.5 text-sm md:text-sm"
          onSend={submit}
          onKeyDown={voice.onKeyDown}
          onChange={(event) => {
            setDraft(event.target.value)
          }}
        />
        <PromptInputFooter>
          <PromptInputTools>
            {voice.status}
            {/* Read out with the box; seen as its tooltip, as on the chat page */}
            <p id={hintId} className="sr-only">
              {t("ai.assistant.hint")}
            </p>
          </PromptInputTools>
          {voice.button}
          <PromptInputSubmit
            waiting={pending}
            label={t("ai.assistant.send")}
            disabled={pending || draft.trim() === ""}
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  )
}

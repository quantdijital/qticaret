import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"

const EXAMPLES = ["sales", "top", "stock", "payments", "returns", "customers"] as const

/** A new chat: a short greeting and questions about the shop to start from with a click. */
export function ChatEmpty({ onAsk }: { onAsk: (question: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-4 py-8">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-[22px] leading-7 font-semibold">{t("ai.chat.greeting")}</h2>
        <p className="text-sm text-muted-foreground">{t("ai.chat.greetingText")}</p>
      </div>
      <div
        role="group"
        aria-label={t("ai.chat.examplesLabel")}
        className="grid gap-2 sm:grid-cols-2"
      >
        {EXAMPLES.map((which) => {
          const question = t(`ai.chat.examples.${which}`)
          return (
            <button
              key={which}
              type="button"
              onClick={() => {
                onAsk(question)
              }}
              className={cn(
                "rounded-md border bg-background px-3 py-2.5 text-left text-sm leading-5",
                "transition-colors hover:bg-accent hover:text-accent-foreground",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              )}
            >
              {question}
            </button>
          )
        })}
      </div>
    </div>
  )
}

import { useTranslation } from "react-i18next"
import { EmptyState, ErrorState } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"

const isNotFound = (error: unknown) => (error as { status?: unknown } | null)?.status === 404

/** An open conversation that did not load: gone (a new chat instead), or a retry. */
export function ChatLoadFailed({
  error,
  onNew,
  onRetry,
}: {
  error: unknown
  onNew: () => void
  onRetry: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      {isNotFound(error) ? (
        <EmptyState
          text={t("ai.chat.notFound")}
          action={
            <Button type="button" variant="outline" onClick={onNew}>
              {t("ai.chat.newChat")}
            </Button>
          }
        />
      ) : (
        <ErrorState text={t("ai.chat.loadError")} onRetry={onRetry} />
      )}
    </div>
  )
}

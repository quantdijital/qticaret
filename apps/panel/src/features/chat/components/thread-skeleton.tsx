import { useTranslation } from "react-i18next"
import { Skeleton } from "@qticaret/admin-ui/ui/skeleton"

/** A conversation on its way: the shape of a question and its reply, not grey rows. */
export function ThreadSkeleton() {
  const { t } = useTranslation()
  return (
    <div
      aria-busy="true"
      className="mx-auto flex w-full max-w-[760px] flex-col gap-8 px-4 py-6 md:px-6"
    >
      <span className="sr-only">{t("ai.chat.loading")}</span>
      {[0, 1].map((each) => (
        <div key={each} className="flex flex-col gap-6">
          <Skeleton className="h-10 w-2/5 self-end rounded-2xl" />
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-3/5" />
            {each === 0 ? <Skeleton className="mt-2 h-40 w-full rounded-lg" /> : null}
          </div>
        </div>
      ))}
    </div>
  )
}

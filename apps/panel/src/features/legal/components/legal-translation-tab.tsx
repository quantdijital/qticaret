import type { JSONContent } from "@tiptap/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckCircle2, Copy, FileText, Loader2, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { ConfirmDialog } from "@qticaret/admin-ui/patterns/confirm-dialog"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { StatusBadge } from "@qticaret/admin-ui/patterns/status-badge"
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@qticaret/admin-ui/ui/alert"
import { Button } from "@qticaret/admin-ui/ui/button"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { useCan } from "@/features/auth/api/staff"
import {
  legalTranslationQuery,
  legalTranslationStarterQuery,
  useSaveLegalTranslation,
} from "@/features/legal/api"
import type { LegalKind, LegalLocale, LegalTranslation } from "@/features/legal/api"
import { LegalTranslationEditor } from "@/features/legal/components/legal-translation-editor"
import { errorText } from "@/lib/errors"

const T = "settings.legal.translation"
const EMPTY: JSONContent = { type: "doc", content: [{ type: "paragraph" }] }

interface Text {
  title: string
  body: JSONContent
}

/** The language's state: the Turkish version it translates and whether shoppers read it. */
function StateCard({ data }: { data: LegalTranslation }) {
  const { t } = useTranslation()
  const status = data.translation?.translation_status ?? null
  return (
    <SectionCard
      title={t(`${T}.state.title`)}
      description={t(`${T}.state.text`, { version: data.source?.version ?? 0 })}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge tone={status === "approved" ? "success" : status ? "info" : "warning"}>
          {t(`${T}.status.${status ?? "none"}`)}
        </StatusBadge>
        {status === "approved" && data.translation?.approved_at ? (
          <span className="text-muted-foreground">
            {t(`${T}.state.approvedAt`, { date: formatDateTime(data.translation.approved_at) })}
          </span>
        ) : (
          <span className="text-muted-foreground">{t(`${T}.state.notShown`)}</span>
        )}
      </div>
    </SectionCard>
  )
}

/** No text in the language yet: from the platform's DRAFT starter, the earlier version's, or nothing. */
function StartCard({ data, onStart }: { data: LegalTranslation; onStart: (text: Text) => void }) {
  const { t } = useTranslation()
  const can = useCan("legalTexts")
  const client = useQueryClient()
  const locale = data.locale
  const [loading, setLoading] = useState(false)
  return (
    <SectionCard title={t(`${T}.start.title`)} description={t(`${T}.start.text`)}>
      {can ? (
        <div className="flex flex-wrap gap-2">
          {data.has_starter ? (
            <Button
              disabled={loading}
              onClick={() => {
                setLoading(true)
                void client
                  .query(legalTranslationStarterQuery(data.kind, locale))
                  .then(({ starter }) => {
                    onStart(starter)
                  })
                  .catch((failure: unknown) => toast.error(errorText(t, failure)))
                  .finally(() => {
                    setLoading(false)
                  })
              }}
            >
              {loading ? <Loader2 className="animate-spin" /> : <FileText />}
              {t(`${T}.start.starter`)}
            </Button>
          ) : null}
          {data.previous ? (
            <Button
              variant="outline"
              onClick={() => {
                if (data.previous) {
                  onStart({ title: data.previous.title, body: data.previous.body })
                }
              }}
            >
              <Copy />
              {t(`${T}.start.previous`, { version: data.previous.version })}
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={() => {
              onStart({ title: t(`${T}.titles.${data.kind}`), body: EMPTY })
            }}
          >
            {t(`${T}.start.blank`)}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t(`${T}.start.readOnly`)}</p>
      )}
    </SectionCard>
  )
}

/**
 * A legal text's tab in another language (docs/24 E1): it translates the
 * Turkish version in force, and shoppers read and accept it only once
 * approved; the Turkish text stays the one in force and is linked beside
 * it. The platform's starters are DRAFTS for the shop's lawyer to check.
 */
export function LegalTranslationTab({ kind, locale }: { kind: LegalKind; locale: LegalLocale }) {
  const { t } = useTranslation()
  const can = useCan("legalTexts")
  const query = useQuery(legalTranslationQuery(kind, locale))
  const save = useSaveLegalTranslation(kind, locale)
  const [approving, setApproving] = useState<Text | null>(null)
  const onError = (failure: unknown) => toast.error(errorText(t, failure))
  if (query.isError) {
    return <ErrorState text={errorText(t, query.error)} onRetry={() => void query.refetch()} />
  }
  const data = query.data
  if (!data) {
    return <LoadingRows rows={4} />
  }
  if (!data.source) {
    return (
      <SectionCard title={t(`${T}.noSource.title`)} description={t(`${T}.noSource.text`)}>
        {null}
      </SectionCard>
    )
  }
  const own = data.translation
  const approved = own?.translation_status === "approved"
  return (
    <div className="flex flex-col gap-6">
      {!approved ? (
        <Alert>
          <TriangleAlert />
          <AlertTitle>{t(`${T}.notice.title`)}</AlertTitle>
          <AlertDescription>{t(`${T}.notice.text`)}</AlertDescription>
          {own && can ? (
            <AlertAction>
              <Button
                size="sm"
                disabled={save.isPending}
                onClick={() => {
                  setApproving({ title: own.title, body: own.body })
                }}
              >
                <CheckCircle2 />
                {t(`${T}.actions.approve`)}
              </Button>
            </AlertAction>
          ) : null}
        </Alert>
      ) : null}
      <StateCard data={data} />
      {own ? (
        <LegalTranslationEditor
          key={`${own.id}-${own.updated_at ?? ""}`}
          kind={kind}
          locale={locale}
          stored={own}
          approved={approved}
          onApprove={setApproving}
        />
      ) : (
        <StartCard
          data={data}
          onStart={(text) => {
            save.mutate({ ...text, translation_status: "draft" }, { onError })
          }}
        />
      )}
      <ConfirmDialog
        open={approving !== null}
        onOpenChange={(open) => {
          if (!open) {
            setApproving(null)
          }
        }}
        title={t(`${T}.approve.title`)}
        description={t(`${T}.approve.text`, { version: data.source.version })}
        confirmLabel={t(`${T}.actions.approve`)}
        onConfirm={() => {
          const text = approving
          setApproving(null)
          if (text) {
            save.mutate(text, {
              onSuccess: () => toast.success(t(`${T}.approve.done`)),
              onError,
            })
          }
        }}
      />
    </div>
  )
}

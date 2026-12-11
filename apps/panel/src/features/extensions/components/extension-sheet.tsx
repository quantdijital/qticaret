import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { useIsMobile } from "@qticaret/admin-ui/hooks/use-mobile"
import { formatDateTime } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@qticaret/admin-ui/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@qticaret/admin-ui/ui/tabs"
import { useTestIntegration } from "@/features/settings/api/integrations"
import { errorText } from "@/lib/errors"
import type { ExtensionFacts } from "../facts"
import { screenOf } from "../links"
import type { ExtensionView } from "../state"
import type { Toggler } from "../use-toggle"
import { ExtensionMark } from "./extension-mark"
import { ExtensionStatusLine } from "./extension-status"
import { FactsList, SheetGeneral } from "./sheet-general"

const S = "extensions.sheet"

/** "Test et" with the stored account, as Ayarlar > Entegrasyonlar tests it. */
function TestButton({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation()
  const test = useTestIntegration()
  const I = "settings.integrations.tested"
  return (
    <Button
      variant="outline"
      disabled={test.isPending}
      onClick={() => {
        test.mutate(id, {
          onSuccess: ({ check }) => {
            if (check === "valid") {
              toast.success(t(`${I}.valid`, { name }))
            } else if (check === "unreachable" || check === "unconfirmed") {
              toast.warning(t(`${I}.${check}`, { name }))
            } else {
              toast.error(t(`${I}.${check ?? "failed"}`, { name }))
            }
          },
          onError: (failure) => toast.error(errorText(t, failure)),
        })
      }}
    >
      {t(`${S}.test`)}
    </Button>
  )
}

/**
 * An entry's detail as a side panel (a bottom sheet on a phone): its mark
 * and where it stands, then Genel (facts, related switches, last
 * changes), Bağlantı (the account, set up on its settings screen) and
 * Hatalar (the provider's last failed calls), its actions at the foot.
 */
export function ExtensionSheet({
  view,
  views,
  facts,
  toggler,
  onOpen,
  onClose,
}: {
  view: ExtensionView | undefined
  views: readonly ExtensionView[]
  facts: ExtensionFacts
  toggler: Toggler
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const phone = useIsMobile()
  const [tab, setTab] = useState("general")
  const [shownId, setShownId] = useState(view?.entry.id)
  // Another entry opened: its detail starts on Genel
  if (view && view.entry.id !== shownId) {
    setShownId(view.entry.id)
    setTab("general")
  }
  const entry = view?.entry
  const row = entry
    ? facts.overview?.find((each) => each.id === (entry.credential ?? entry.id))
    : undefined
  const connection =
    entry !== undefined && (entry.kind === "connect" || entry.credential !== undefined)
  const name = entry ? t(`extensions.items.${entry.id}.name`) : ""
  return (
    <Sheet
      open={view !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <SheetContent
        side={phone ? "bottom" : "right"}
        // No ring on the first tab for a mouse or a finger: the panel itself takes focus
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) {
            event.currentTarget.focus()
          }
        }}
        tabIndex={-1}
        className={cn(
          "gap-0 p-0 outline-none data-[state=closed]:duration-150 data-[state=open]:duration-200",
          phone ? "max-h-[92dvh] rounded-t-xl" : "w-full sm:max-w-(--dialog-width-md)"
        )}
      >
        {view && entry ? (
          <>
            <SheetHeader className="flex-row items-center gap-3.5 pt-5 pb-3">
              {entry.mark ? <ExtensionMark mark={entry.mark} size="head" /> : null}
              <div className="flex min-w-0 flex-col gap-1">
                <SheetTitle>{name}</SheetTitle>
                <SheetDescription asChild>
                  <div>
                    {view.status === "tool" ? (
                      t(`extensions.items.${entry.id}.text`)
                    ) : (
                      <ExtensionStatusLine status={view.status} live={view.reading?.live} />
                    )}
                  </div>
                </SheetDescription>
              </div>
            </SheetHeader>
            <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
              <TabsList
                variant="line"
                className={cn(
                  "h-10 w-full justify-start border-b px-5",
                  !connection && !row && "sr-only"
                )}
              >
                <TabsTrigger value="general" className="flex-none">
                  {t(`${S}.tabs.general`)}
                </TabsTrigger>
                {connection ? (
                  <TabsTrigger value="connection" className="flex-none">
                    {t(`${S}.tabs.connection`)}
                  </TabsTrigger>
                ) : null}
                {row ? (
                  <TabsTrigger value="errors" className="flex-none">
                    {t(`${S}.tabs.errors`)}
                  </TabsTrigger>
                ) : null}
              </TabsList>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 [scrollbar-width:thin]">
                <TabsContent value="general">
                  <SheetGeneral
                    view={view}
                    views={views}
                    facts={facts}
                    toggler={toggler}
                    onOpen={onOpen}
                  />
                </TabsContent>
                <TabsContent value="connection" className="flex flex-col gap-4">
                  <FactsList
                    facts={[...(view.reading?.strip ?? []), ...(view.reading?.details ?? [])]}
                  />
                  <Button asChild variant="outline" className="self-start">
                    <Link {...screenOf(entry.id)}>{t(`${S}.accountSettings`)}</Link>
                  </Button>
                </TabsContent>
                <TabsContent value="errors">
                  {row && row.failures.length > 0 ? (
                    <ul className="divide-y rounded-lg border">
                      {row.failures.map((failure) => (
                        <li
                          key={`${failure.at}-${failure.path}`}
                          className="flex flex-col gap-0.5 px-3.5 py-2.5"
                        >
                          <span className="font-mono text-[12px]">
                            {failure.method} {failure.path}
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {formatDateTime(failure.at)} · {failure.code}
                            {failure.status ? ` · ${String(failure.status)}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">{t(`${S}.noErrors`)}</p>
                  )}
                </TabsContent>
              </div>
            </Tabs>
            <SheetFooter className="flex-row justify-end gap-2 border-t pb-[calc(1rem+var(--sab,0px))]">
              {row?.test === "account" ? <TestButton id={row.id} name={name} /> : null}
              <Button asChild>
                <Link {...screenOf(entry.id)}>{t(`${S}.openSettings`)}</Link>
              </Button>
            </SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

import { Loader2, RotateCcw } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { useDiscardGuard } from "@qticaret/admin-ui/patterns/use-discard-guard"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@qticaret/admin-ui/ui/sheet"
import { errorText } from "@/lib/errors"
import { useSaveProductLayout } from "./api"
import { LayoutList } from "./layout-list"
import { DEFAULT_LAYOUT, TAB_KEYS, sameLayout } from "./parts"
import { PresetPicker, ShortcutsHint } from "./preset-picker"
import { ScopePicker } from "./scope-picker"
import type { LayoutScope } from "./scope-picker"
import type { PartKey, ProductLayout } from "./parts"

const L = "products.layout"

/**
 * "Sayfayı düzenle" (docs/06 "Ürün sayfası"): the product page's parts,
 * each column in its order, to hide or move; the page behind follows the
 * draft as it changes. "Kaydet" keeps it for the person alone ("Yalnız
 * benim için", in this browser) or for the whole shop ("Tüm mağaza için",
 * for whoever may change its settings; the person's own layout then goes,
 * so they see what they saved). Their own layout, while they keep one, is
 * said at the top with the way back to the shop's. Closing without saving
 * asks first when something changed, then puts the page back as it was.
 */
export function LayoutSheet({
  saved,
  draft,
  onDraft,
  personal,
  onPersonal,
  canShop,
}: {
  /** The layout the person sees: their own, else the shop's. */
  saved: ProductLayout
  /** Null: closed. */
  draft: ProductLayout | null
  onDraft: (draft: ProductLayout | null) => void
  /** Keeps a layout of their own. */
  personal: boolean
  /** Keeps (or with null drops) the person's own layout. */
  onPersonal: (layout: ProductLayout | null) => void
  /** May change the shop's settings, so its layout. */
  canShop: boolean
}) {
  const { t } = useTranslation()
  const save = useSaveProductLayout()
  // Chosen in this opening; until then the layout they are seeing
  const [chosen, setChosen] = useState<LayoutScope | null>(null)
  const scope: LayoutScope = canShop ? (chosen ?? (personal ? "mine" : "shop")) : "mine"
  const changed = draft !== null && !sameLayout(draft, saved)
  const { guard, confirm } = useDiscardGuard(changed)
  const done = () => {
    setChosen(null)
    onDraft(null)
  }
  const close = () => {
    guard(done)
  }
  const backToShop = () => {
    guard(() => {
      onPersonal(null)
      toast.success(t(`${L}.backedToShop`))
      done()
    })
  }
  const layout = draft ?? saved
  const hidden = new Set<PartKey>(layout.hidden)
  const toggle = (key: PartKey) => {
    onDraft({
      ...layout,
      hidden: hidden.has(key)
        ? layout.hidden.filter((each) => each !== key)
        : [...layout.hidden, key],
    })
  }
  return (
    <>
      <Sheet
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open) {
            close()
          }
        }}
      >
        <SheetContent className="w-full gap-0 sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{t(`${L}.title`)}</SheetTitle>
            <SheetDescription>{t(`${L}.description`)}</SheetDescription>
          </SheetHeader>
          <div
            data-scroll-area="y"
            className="flex flex-1 flex-col gap-6 overflow-y-auto px-6 pb-6"
          >
            {personal ? (
              <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2">
                <p className="text-[13px] text-muted-foreground">{t(`${L}.personalNote`)}</p>
                <Button type="button" variant="outline" size="sm" onClick={backToShop}>
                  {t(`${L}.backToShop`)}
                </Button>
              </div>
            ) : null}
            <PresetPicker layout={layout} onDraft={onDraft} />
            <LayoutList
              title={t(`${L}.main`)}
              order={layout.main}
              hidden={hidden}
              onOrder={(main) => {
                onDraft({ ...layout, main })
              }}
              onToggle={toggle}
            />
            {/* The data card's tabs keep their order: only shown or hidden */}
            <LayoutList title={t(`${L}.tabs`)} order={TAB_KEYS} hidden={hidden} onToggle={toggle} />
            <LayoutList
              title={t(`${L}.side`)}
              order={layout.side}
              hidden={hidden}
              onOrder={(side) => {
                onDraft({ ...layout, side })
              }}
              onToggle={toggle}
            />
            <ShortcutsHint />
          </div>
          <div className="border-t px-6 py-4">
            <ScopePicker scope={scope} onScope={setChosen} canShop={canShop} personal={personal} />
          </div>
          <SheetFooter className="mt-0 flex-row items-center justify-between gap-2 border-t">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={sameLayout(layout, DEFAULT_LAYOUT)}
              onClick={() => {
                onDraft(DEFAULT_LAYOUT)
              }}
            >
              <RotateCcw />
              {t(`${L}.reset`)}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="cancel" size="sm" onClick={close}>
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={save.isPending}
                onClick={() => {
                  if (scope === "mine") {
                    onPersonal(layout)
                    toast.success(t(`${L}.savedMine`))
                    done()
                    return
                  }
                  save.saveLayout(layout, {
                    onSuccess: () => {
                      // Saved for everyone: the person sees it too
                      onPersonal(null)
                      toast.success(t(`${L}.saved`))
                      done()
                    },
                    onError: (failure) => toast.error(errorText(t, failure)),
                  })
                }}
              >
                {save.isPending ? <Loader2 className="animate-spin" /> : null}
                {t("common.save")}
              </Button>
            </div>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {confirm}
    </>
  )
}

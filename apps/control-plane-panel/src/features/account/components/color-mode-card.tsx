import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { SectionCard } from "@qticaret/admin-ui/patterns/section-card"
import { ToggleGroup, ToggleGroupItem } from "@qticaret/admin-ui/ui/toggle-group"
import { useSaveColorMode } from "@/features/appearance/api"
import type { Me } from "@/features/auth/api"
import { errorText } from "@/lib/errors"

const OPTIONS = ["platform", "light", "dark", "system"] as const

/**
 * One's own light or dark (adr/0061 Ek 2026-12-10), kept with one's account
 * so every browser shows the same; "Varsayılan" follows the platform's.
 */
export function ColorModeCard({ me }: { me: Me }) {
  const { t } = useTranslation()
  const save = useSaveColorMode()
  return (
    <SectionCard title={t("appearance.personal.title")} description={t("appearance.personal.text")}>
      <ToggleGroup
        type="single"
        variant="outline"
        aria-label={t("appearance.personal.label")}
        value={me.color_mode ?? "platform"}
        disabled={save.isPending}
        onValueChange={(next) => {
          if (!next) {
            return
          }
          save.mutate(next === "platform" ? null : (next as Me["color_mode"]), {
            onSuccess: () => {
              toast.success(t("appearance.personal.saved"))
            },
            onError: (failure) => {
              toast.error(errorText(t, failure))
            },
          })
        }}
        className="w-full"
      >
        {OPTIONS.map((option) => (
          <ToggleGroupItem
            key={option}
            value={option}
            className="flex-1 px-3 text-[13px] data-[state=on]:bg-accent data-[state=on]:font-medium data-[state=on]:text-accent-foreground"
          >
            {t(`appearance.personal.options.${option}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SectionCard>
  )
}

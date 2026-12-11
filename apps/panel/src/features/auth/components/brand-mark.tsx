import { useTranslation } from "react-i18next"
import { cn } from "@qticaret/admin-ui/lib/utils"

// `docs/marka/isaret.svg`: the "Q/" mark, outlined (Hanken Grotesk ExtraBold, SIL OFL 1.1)
const Q =
  "M279.03 824.85Q212.10 824.85 160.38 794.09Q108.66 763.33 79.93 707.90Q51.20 652.46 51.20 578.10Q51.20 503.73 79.93 448.29Q108.66 392.86 160.04 361.76Q211.42 330.66 279.03 330.66Q347.31 330.66 398.69 361.42Q450.07 392.18 478.80 447.62Q507.53 503.05 507.53 578.10Q507.53 652.46 478.46 707.90Q449.39 763.33 398.01 794.09Q346.63 824.85 279.03 824.85ZM478.46 853.25L282.41 664.63L338.52 604.46L535.93 797.13ZM279.03 732.23Q319.59 732.23 348.66 713.31Q377.73 694.38 393.96 659.56Q410.18 624.74 410.18 578.10Q410.18 530.77 393.96 495.96Q377.73 461.14 348.66 442.21Q319.59 423.28 278.35 423.28Q239.14 423.28 209.40 441.87Q179.65 460.46 163.76 494.94Q147.87 529.42 147.87 578.10Q147.87 626.10 163.76 660.57Q179.65 695.05 209.40 713.64Q239.14 732.23 279.03 732.23Z"
const SLASH = "M639.59 813.36L723.73 813.36L972.80 190.70L888.66 190.70Z"

/**
 * The platform's "Q/" and its name above the sign-in pages' box. Before a
 * session the panel cannot read the shop's own name or logo (both are
 * behind `/admin`). The Q takes the text colour, the slash the shop's
 * brand colour: no colour of its own, so dark mode and the shop's colour
 * still drive it.
 */
export function BrandMark({ className }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="47.2 186.7 929.6 670.6"
        className="h-6 w-auto shrink-0"
      >
        <path className="fill-foreground" d={Q} />
        <path className="fill-primary" d={SLASH} />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight">{t("app.product")}</span>
    </div>
  )
}

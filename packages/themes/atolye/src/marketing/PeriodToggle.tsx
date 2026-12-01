"use client"

import { useRef, useState } from "react"
import type { PricingToggleView } from "@qticaret/ui"

/**
 * The plans' monthly/yearly switch (satış sitesi planı a): the section's
 * one script. It marks its section `data-period` (the stylesheet shows
 * that price and hides the other, both already on the page, so nothing
 * moves) and `data-period-moved` once pressed, so the new price eases in
 * only after a choice, never on load. Two pressed-state buttons in a
 * named group; the thumb slides under the chosen one.
 */
export function PeriodToggle({ toggle }: { toggle: PricingToggleView }) {
  const [period, setPeriod] = useState(toggle.start)
  const group = useRef<HTMLDivElement>(null)
  const choose = (next: "monthly" | "yearly") => {
    setPeriod(next)
    const section = group.current?.closest("[data-pricing]")
    section?.setAttribute("data-period", next)
    section?.setAttribute("data-period-moved", "")
  }
  return (
    <div
      ref={group}
      role="group"
      aria-label={toggle.label}
      className="gf-period"
      data-period={period}
    >
      {(["monthly", "yearly"] as const).map((each) => (
        <button
          key={each}
          type="button"
          aria-pressed={period === each}
          className="gf-period-option"
          onClick={() => {
            choose(each)
          }}
        >
          {each === "monthly" ? toggle.monthly : toggle.yearly}
          {each === "yearly" && toggle.note && (
            <span className="gf-period-note">{toggle.note}</span>
          )}
        </button>
      ))}
    </div>
  )
}

"use client"

import type { SavedForeignAddressView } from "@qticaret/ui"

/**
 * The signed-in customer's saved foreign addresses (docs/24 §3 D1), each
 * a button that fills the form below with it; the one picked stays
 * outlined. Nothing is sent until the form is.
 */
export function SavedAddressPicker({
  heading,
  saved,
  picked,
  onPick,
  legendClassName,
}: {
  heading: string
  saved: SavedForeignAddressView[]
  picked: string | null
  onPick: (address: SavedForeignAddressView) => void
  legendClassName: string
}) {
  return (
    <fieldset>
      <legend className={legendClassName}>{heading}</legend>
      <ul className="grid gap-3 md:grid-cols-[repeat(2,minmax(0,1fr))]">
        {saved.map((address) => (
          <li key={address.id}>
            <button
              type="button"
              aria-pressed={picked === address.id}
              onClick={() => {
                onPick(address)
              }}
              className="flex w-full cursor-pointer flex-col gap-0.5 rounded-media gf-pane-inner p-4 text-left text-sm outline-offset-0 transition-colors duration-(--dur-micro) hover:bg-paper-3 aria-pressed:outline-2 aria-pressed:outline-text"
            >
              <span className="font-extrabold">{address.name}</span>
              {address.lines.map((line) => (
                <span key={line} className="text-text-2">
                  {line}
                </span>
              ))}
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  )
}

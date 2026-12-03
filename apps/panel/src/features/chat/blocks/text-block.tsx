import { Fragment } from "react"
import type { ReactNode } from "react"
import { placeStyle, revealWords } from "./reveal"
import type { RevealSlot } from "./reveal"
import { textParts } from "./text-parts"
import type { Inline } from "./text-parts"

function inlineText(parts: Inline[], slot: RevealSlot): ReactNode {
  return parts.map((part, index) =>
    part.bold ? (
      <strong key={index} className="font-semibold">
        {revealWords(part.text, slot)}
      </strong>
    ) : (
      <Fragment key={index}>{revealWords(part.text, slot)}</Fragment>
    )
  )
}

/**
 * A reply's words: paragraphs, bullet lines and bold, all as text nodes
 * (never markup). `revealFrom`: a fresh reply, its sentences come in from
 * that place on.
 */
export function TextBlockView({ text, revealFrom }: { text: string; revealFrom?: number }) {
  let next = revealFrom ?? 0
  const slot: RevealSlot = revealFrom === undefined ? undefined : () => next++
  return (
    <div className="flex flex-col gap-3 text-[15px] leading-7 break-words">
      {textParts(text).map((part, index) =>
        part.kind === "list" ? (
          <ul key={index} className="flex list-disc flex-col gap-1 pl-5">
            {/* A bullet line comes in whole, its dot with it */}
            {part.items.map((item, at) => (
              <li
                key={at}
                className={slot ? "ai-reveal-seg" : undefined}
                style={slot ? placeStyle(slot()) : undefined}
              >
                {inlineText(item, undefined)}
              </li>
            ))}
          </ul>
        ) : (
          <p key={index}>
            {part.lines.map((line, at) => (
              <Fragment key={at}>
                {at > 0 ? <br /> : null}
                {inlineText(line, slot)}
              </Fragment>
            ))}
          </p>
        )
      )}
    </div>
  )
}

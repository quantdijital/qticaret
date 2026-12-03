import { Fragment } from "react"
import { textParts } from "./text-parts"
import type { Inline } from "./text-parts"

function InlineText({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((part, index) =>
        part.bold ? (
          <strong key={index} className="font-semibold">
            {part.text}
          </strong>
        ) : (
          <Fragment key={index}>{part.text}</Fragment>
        )
      )}
    </>
  )
}

/** A reply's words: paragraphs, bullet lines and bold, all as text nodes (never markup). */
export function TextBlockView({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-3 text-[15px] leading-7 break-words">
      {textParts(text).map((part, index) =>
        part.kind === "list" ? (
          <ul key={index} className="flex list-disc flex-col gap-1 pl-5">
            {part.items.map((item, at) => (
              <li key={at}>
                <InlineText parts={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={index}>
            {part.lines.map((line, at) => (
              <Fragment key={at}>
                {at > 0 ? <br /> : null}
                <InlineText parts={line} />
              </Fragment>
            ))}
          </p>
        )
      )}
    </div>
  )
}

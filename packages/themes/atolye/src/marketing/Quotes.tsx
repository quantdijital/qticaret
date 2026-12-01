import { scrollerSettingsOf } from "@qticaret/types/section-scroller"
import { fieldKey, fieldMark } from "@qticaret/ui"
import type { QuoteView } from "@qticaret/ui"
import { Container } from "../parts/Container"
import { Scroller } from "../parts/Scroller"
import { headingId, type Of } from "../sections/plan"
import { SectionHead } from "../sections/SectionHead"
import { MarketingHead, MarkPicture, named } from "./MarketingHead"

type Section = Of<"quotes">

/** Who said it: their photo (else their initials), name, and role and company joined by a comma. */
function Person({ quote, marks }: { quote: QuoteView; marks: (key: string) => object }) {
  const where = [quote.role, quote.company].filter(Boolean).join(", ")
  return (
    <figcaption className="gf-quote-person">
      {quote.photo ? (
        <MarkPicture image={quote.photo} alt="" sizes="40px" className="gf-quote-face" />
      ) : (
        <span aria-hidden="true" className="gf-quote-face gf-quote-initials">
          {quote.initials}
        </span>
      )}
      <span className="gf-quote-who">
        <span className="gf-quote-name" {...marks("name")}>
          {quote.name}
        </span>
        {where && <span className="gf-quote-where">{where}</span>}
      </span>
      {quote.logo && (
        <MarkPicture
          image={quote.logo}
          alt={quote.company ?? quote.logo.alt}
          sizes="6rem"
          className="gf-quote-logo"
        />
      )}
    </figcaption>
  )
}

function Quote({ quote, at, section }: { quote: QuoteView; at: number; section: Section }) {
  const marks = (key: string) => fieldMark(section.editor, fieldKey("items", at, key))
  return (
    <figure className="gf-quote" data-frame={section.frame}>
      <blockquote className="gf-quote-text" {...marks("text")}>
        {/* The opening mark hangs left of the words' edge, so every line starts on it */}
        <p>
          <span className="gf-quote-open">“</span>
          {quote.text}”
        </p>
      </blockquote>
      <Person quote={quote} marks={marks} />
    </figure>
  )
}

/**
 * What customers say (`quotes`, satış sitesi planı d): each quote a
 * `<figure>`, its words a `<blockquote>`, who said it the caption (photo
 * or initials, name, then role and company). `grid`: two or three in a
 * row, with `lead` the first set large across the row, so the strongest
 * word reads first and the rest follow smaller; each on a tinted card or
 * on the ground under a rule (`frame`). `carousel`: one card each in the
 * scroller kit's row (its arrows, keyboard and pause as the kit's).
 * The words are the shop's own; nothing here is a rating.
 */
export function Quotes({ section }: { section: Section }) {
  const id = headingId(section.id)
  const items = section.items.map((quote, at) => (
    <Quote key={`${String(at)}-${quote.name}`} quote={quote} at={at} section={section} />
  ))
  if (section.variant === "carousel") {
    return (
      <section
        {...named(id, section.title, section.label)}
        className="gf-section"
        data-quotes="carousel"
      >
        <Container>
          <Scroller
            settings={scrollerSettingsOf(section.scroller)}
            words={{ label: section.title ?? section.label, ...section.words }}
            head={
              section.title ? (
                <SectionHead id={id} title={section.title} marks={section.editor} lines={section} />
              ) : undefined
            }
          >
            {items}
          </Scroller>
        </Container>
      </section>
    )
  }
  return (
    <section {...named(id, section.title, section.label)} className="gf-section">
      <Container className="flex flex-col gap-(--head-gap)">
        <MarketingHead
          id={id}
          title={section.title}
          intro={section.intro}
          lines={section}
          marks={section.editor}
        />
        <ul
          role="list"
          className="gf-quotes"
          data-columns={section.columns}
          data-lead={section.lead === "on" && section.items.length > 1 ? "" : undefined}
        >
          {items.map((item, at) => (
            <li key={at}>{item}</li>
          ))}
        </ul>
      </Container>
    </section>
  )
}

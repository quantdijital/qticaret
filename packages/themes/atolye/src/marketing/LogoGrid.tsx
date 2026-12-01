import { fieldKey, fieldMark } from "@qticaret/ui"
import type { LogoItemView } from "@qticaret/ui"
import { Container } from "../parts/Container"
import { headingId, type Of } from "../sections/plan"
import { MarqueeToggle } from "../sections/MarqueeToggle"
import { MarketingHead, MarkPicture, named } from "./MarketingHead"

type Section = Of<"logo_grid">

/** One mark at its own shape, the box's height from the section's size; a link names it. */
function Logo({ item, marks }: { item: LogoItemView; marks: object }) {
  const picture = (
    <MarkPicture image={item.image} alt={item.name} sizes="12rem" className="gf-logo-img" />
  )
  return item.link ? (
    <a href={item.link.path} className="gf-logo" {...marks}>
      {picture}
    </a>
  ) : (
    <span className="gf-logo" {...marks}>
      {picture}
    </span>
  )
}

function Items({ section, copy }: { section: Section; copy?: boolean }) {
  return section.items.map((item, at) => (
    <li key={`${String(at)}-${item.name}`}>
      <Logo
        item={item}
        marks={copy ? {} : fieldMark(section.editor, fieldKey("items", at, "name"))}
      />
    </li>
  ))
}

/**
 * The logo wall (`logo_grid`, satış sitesi planı c): the marks of the
 * shops, brands or partners the shop names, never an SVG (the library's
 * pictures, AVIF/WebP, lazy, their width and height set: no shift).
 * `grid`: rows of four to six (two or three on a phone), each mark alone
 * on the ground or on its own tile; `grayscale` keeps them grey until the
 * pointer or the keyboard reaches one. `marquee`: one row sliding at the
 * shop's speed, its second copy hidden from screen readers and the
 * keyboard; the pointer, the focus and the pause button (WCAG 2.2.2) hold
 * it, and a visitor asking for less motion sees the marks wrapped and
 * still. Only transform moves; the stylesheet does all of it but the
 * button.
 */
export function LogoGrid({ section }: { section: Section }) {
  const id = headingId(section.id)
  const shared = {
    "data-size": section.size,
    "data-tiles": section.tiles,
    "data-grayscale": section.grayscale,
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
        {section.variant === "marquee" ? (
          <div
            className="gf-logos-marquee"
            data-logo-marquee=""
            data-speed={section.speed}
            {...shared}
          >
            <div className="gf-logos-view">
              <div className="gf-logos-track">
                <ul role="list" className="gf-logos-copy">
                  <Items section={section} />
                </ul>
                <ul role="list" className="gf-logos-copy" data-loop="" aria-hidden="true" inert>
                  <Items section={section} copy />
                </ul>
              </div>
            </div>
            <MarqueeToggle
              pause={section.words.pause}
              play={section.words.play}
              scope="[data-logo-marquee]"
              className="gf-logos-toggle"
            />
          </div>
        ) : (
          <ul
            role="list"
            className="gf-logos"
            data-columns={section.columns}
            data-columns-mobile={section.columns_mobile}
            {...shared}
          >
            <Items section={section} />
          </ul>
        )}
      </Container>
    </section>
  )
}

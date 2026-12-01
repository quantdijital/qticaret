import { Check, Minus } from "lucide-react"
import { fieldKey, fieldMark } from "@qticaret/ui"
import type { CompareCellView } from "@qticaret/ui"
import { Container } from "../parts/Container"
import { headingId, type Of } from "../sections/plan"
import { MarketingHead, named } from "./MarketingHead"

type Words = Of<"compare_table">["words"]

/** One answer: a tick, a short line (the same icon set and stroke), the "Yakında" badge or the shop's own words. */
function Cell({ cell, words }: { cell: CompareCellView; words: Words }) {
  switch (cell.kind) {
    case "yes":
      return (
        <>
          <Check aria-hidden="true" className="gf-compare-yes" strokeWidth={2.5} />
          <span className="sr-only">{words.yes}</span>
        </>
      )
    case "no":
      return (
        <>
          <Minus aria-hidden="true" className="gf-compare-no" strokeWidth={2.5} />
          <span className="sr-only">{words.no}</span>
        </>
      )
    case "soon":
      return <span className="gf-soon">{words.soon}</span>
    case "text":
      return <span className="gf-compare-text">{cell.text}</span>
  }
}

/**
 * The comparison table (`compare_table`, satış sitesi planı b): a real
 * `<table>`, the columns' names in its head, each group a `<tbody>` headed
 * by a row naming it, each line's name a row header with its short hint
 * under. The first column stays on the left while a narrow screen scrolls
 * the table sideways (the scrolling box is a named region the keyboard can
 * reach); from 1024 px, with `sticky`, the head stays under the shop's
 * header while the page scrolls past a long table. The highlighted column
 * is the well's tint down its length, its name over the shop's colour line.
 * One drawing only: a table has no second shape worth a setting.
 */
export function CompareTable({ section }: { section: Of<"compare_table"> }) {
  const id = headingId(section.id)
  const { words } = section
  const span = section.columns.length + 1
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
        <div
          className="gf-compare-scroll"
          role="region"
          tabIndex={0}
          aria-label={words.scroll}
          data-sticky={section.sticky ? "" : undefined}
        >
          <table
            className="gf-compare"
            data-stripes={section.stripes ? "" : undefined}
            data-columns={section.columns.length}
          >
            <thead>
              <tr>
                <th scope="col" className="gf-compare-corner">
                  <span className="sr-only">{words.feature}</span>
                </th>
                {section.columns.map((column, at) => (
                  <th
                    key={`${String(at)}-${column.name}`}
                    scope="col"
                    data-highlighted={column.highlighted ? "" : undefined}
                    {...fieldMark(section.editor, fieldKey("columns", at, "name"))}
                  >
                    {column.name}
                  </th>
                ))}
              </tr>
            </thead>
            {section.groups.map((group, g) => (
              <tbody key={`${String(g)}-${group.title ?? ""}`}>
                {group.title && (
                  <tr className="gf-compare-group">
                    <th
                      scope="rowgroup"
                      colSpan={span}
                      {...fieldMark(section.editor, fieldKey("groups", g, "title"))}
                    >
                      <span className="gf-compare-group-name">{group.title}</span>
                    </th>
                  </tr>
                )}
                {group.rows.map((row, r) => (
                  <tr key={`${String(r)}-${row.label}`}>
                    <th scope="row">
                      <span className="gf-compare-label">{row.label}</span>
                      {row.hint && <span className="gf-compare-hint">{row.hint}</span>}
                    </th>
                    {row.cells.map((cell, c) => (
                      <td
                        key={c}
                        data-highlighted={section.columns[c]?.highlighted ? "" : undefined}
                      >
                        <Cell cell={cell} words={words} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </Container>
    </section>
  )
}
